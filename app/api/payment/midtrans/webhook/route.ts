
import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type MidtransNotification = {
  order_id?: string;
  status_code?: string;
  gross_amount?: string;
  signature_key?: string;
  transaction_status?: string;
  fraud_status?: string;
  payment_type?: string;
  transaction_id?: string;
  transaction_time?: string;
  settlement_time?: string;
  [key: string]: unknown;
};

function verifySignature(body: MidtransNotification, serverKey: string) {
  const { order_id, status_code, gross_amount, signature_key } = body;

  if (
    !order_id ||
    !status_code ||
    !gross_amount ||
    !signature_key
  ) {
    return false;
  }

  const expected = createHash("sha512")
    .update(`${order_id}${status_code}${gross_amount}${serverKey}`)
    .digest("hex");

  const actualBuffer = Buffer.from(signature_key, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");

  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function isSuccessful(status: string, fraudStatus?: string) {
  return (
    status === "settlement" ||
    (status === "capture" && fraudStatus === "accept")
  );
}

function paymentTypeFromOrderId(orderId: string): "DP" | "FULL" | null {
  if (orderId.includes("-DP-")) return "DP";
  if (orderId.includes("-FULL-")) return "FULL";
  return null;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as MidtransNotification;

    const {
      order_id,
      transaction_status,
      fraud_status,
      payment_type,
    } = body;

    if (!order_id || !transaction_status) {
      return NextResponse.json(
        { error: "Notifikasi Midtrans tidak lengkap." },
        { status: 400 }
      );
    }

    const serverKey = process.env.MIDTRANS_SERVER_KEY;

    if (!serverKey) {
      console.error("MIDTRANS_SERVER_KEY belum dikonfigurasi.");
      return NextResponse.json(
        { error: "Konfigurasi pembayaran belum lengkap." },
        { status: 500 }
      );
    }

    if (!verifySignature(body, serverKey)) {
      console.error("Signature Midtrans tidak valid:", order_id);
      return NextResponse.json(
        { error: "Signature tidak valid." },
        { status: 401 }
      );
    }

    const transaction = await prisma.transaction.findUnique({
      where: { orderId: order_id },
    });

    if (!transaction || !transaction.bookingId) {
      console.error("Transaksi SportBook tidak ditemukan:", order_id);
      return NextResponse.json(
        { error: "Transaksi SportBook tidak ditemukan." },
        { status: 404 }
      );
    }

    const bookingId = transaction.bookingId;
    const paymentPurpose =
      paymentTypeFromOrderId(order_id) ??
      ((transaction.raw as Record<string, unknown> | null)
        ?.paymentPurpose === "DP"
        ? "DP"
        : "FULL");

    const successful = isSuccessful(
      transaction_status,
      fraud_status
    );

    const failedStatuses = ["deny", "cancel", "expire"];

    // Tolak perubahan dari status final ke status yang lebih lama.
    // Refund/chargeback memerlukan penanganan terpisah.
    const existingStatus = transaction.status.toLowerCase();

    if (
      ["settlement", "capture"].includes(existingStatus) &&
      ["pending", "deny", "cancel", "expire"].includes(
        transaction_status
      )
    ) {
      console.warn("Notifikasi lama diabaikan:", {
        order_id,
        existingStatus,
        transaction_status,
      });

      return NextResponse.json({ success: true, ignored: true });
    }

    if (
      ["deny", "cancel", "expire"].includes(existingStatus) &&
      transaction_status === "pending"
    ) {
      return NextResponse.json({ success: true, ignored: true });
    }

    const result = await prisma.$transaction(async (tx) => {
      const currentTransaction = await tx.transaction.findUnique({
        where: { orderId: order_id },
      });

      if (!currentTransaction || currentTransaction.bookingId !== bookingId) {
        throw new Error("Transaksi berubah atau tidak cocok.");
      }

      const currentStatus = currentTransaction.status.toLowerCase();

      // Jangan menurunkan status transaksi yang sudah berhasil.
      const alreadySuccessful = ["settlement", "capture"].includes(
        currentStatus
      );

      if (
        alreadySuccessful &&
        !successful
      ) {
        const currentBooking = await tx.booking.findUnique({
          where: { id: bookingId },
        });

        return {
          paymentStatus: currentBooking?.paymentStatus ?? "UNPAID",
          paidAmount: currentBooking?.paidAmount ?? 0,
          remainingAmount: Math.max(
            0,
            (currentBooking?.totalAmount ?? 0) -
              (currentBooking?.paidAmount ?? 0)
          ),
          ignored: true,
        };
      }

      // Simpan status notifikasi. Gross amount tetap berasal dari
      // transaksi lokal yang dibuat server, bukan dari request callback.
      await tx.transaction.update({
        where: { orderId: order_id },
        data: {
          status: transaction_status,
          paymentType:
            typeof payment_type === "string"
              ? payment_type
              : currentTransaction.paymentType,
          raw: {
            ...(currentTransaction.raw as Record<string, unknown> ?? {}),
            lastNotification: body as Prisma.InputJsonValue,
            paymentPurpose,
            fraudStatus: fraud_status ?? null,
          } as Prisma.InputJsonValue,
        },
      });

      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: { field: true },
      });

      if (!booking) {
        throw new Error("Booking tidak ditemukan.");
      }

      // Jumlahkan transaksi sukses yang unik berdasarkan orderId.
      const successfulTransactions = await tx.transaction.findMany({
        where: {
          bookingId,
          status: { in: ["settlement", "capture"] },
        },
        select: {
          orderId: true,
          status: true,
          grossAmount: true,
          raw: true,
        },
      });

      const validSuccessfulTransactions = successfulTransactions.filter(
        (item) => {
          const raw = item.raw as Record<string, unknown> | null;
          const purpose =
            paymentTypeFromOrderId(item.orderId) ??
            (raw?.paymentPurpose === "DP" ? "DP" : "FULL");

          // Hanya pembayaran DP dan FULL SportBook.
          return purpose === "DP" || purpose === "FULL";
        }
      );

      const paidAmount = validSuccessfulTransactions.reduce(
        (sum, item) => sum + (item.grossAmount ?? 0),
        0
      );

      const totalAmount =
        booking.totalAmount ?? booking.field.price;

      if (paidAmount > totalAmount) {
        throw new Error(
          `Total transaksi sukses (${paidAmount}) melebihi tagihan (${totalAmount}).`
        );
      }

      const fullyPaid =
        totalAmount > 0 && paidAmount >= totalAmount;

      const pendingTransactions = await tx.transaction.findMany({
        where: {
          bookingId,
          status: "pending",
        },
        select: { orderId: true },
      });

      const otherPending = pendingTransactions.find(
        (item) => item.orderId !== order_id
      );

      let paymentStatus: string;

      if (fullyPaid) {
        paymentStatus = "PAID";
      } else if (paidAmount > 0) {
        paymentStatus = "DP_PAID";
      } else if (otherPending) {
        paymentStatus =
          paymentTypeFromOrderId(otherPending.orderId) === "DP"
            ? "DP_PENDING"
            : "FULL_PENDING";
      } else if (
        transaction_status === "pending" &&
        !failedStatuses.includes(transaction_status)
      ) {
        paymentStatus =
          paymentPurpose === "DP" ? "DP_PENDING" : "FULL_PENDING";
      } else {
        paymentStatus = "UNPAID";
      }

      await tx.booking.update({
        where: { id: bookingId },
        data: {
          paidAmount,
          paymentStatus,
          ...(fullyPaid ? { status: "PAID" } : {}),
        },
      });

      return {
        paymentStatus,
        paidAmount,
        remainingAmount: totalAmount - paidAmount,
        ignored: false,
      };
    });

    console.log("Webhook SportBook diproses:", {
      order_id,
      transaction_status,
      paymentStatus: result.paymentStatus,
      paidAmount: result.paidAmount,
      remainingAmount: result.remainingAmount,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("Error webhook Midtrans SportBook:", error);

    return NextResponse.json(
      { error: "Gagal memproses notifikasi pembayaran." },
      { status: 500 }
    );
  }
}
