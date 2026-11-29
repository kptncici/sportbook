
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { Prisma } from "@prisma/client";
import midtransClient from "midtrans-client";

export const runtime = "nodejs";

type PaymentType = "DP" | "FULL";

type MidtransStatus = {
  transaction_status: string;
  fraud_status?: string;
  gross_amount?: string;
  payment_type?: string;
};

type BookingStatus = "PENDING" | "APPROVED";

function getPaymentType(orderId: string): PaymentType | null {
  if (orderId.includes("-DP-")) return "DP";
  if (orderId.includes("-FULL-")) return "FULL";
  return null;
}

function isSuccessful(status: MidtransStatus): boolean {
  return (
    status.transaction_status === "settlement" ||
    (
      status.transaction_status === "capture" &&
      status.fraud_status === "accept"
    )
  );
}

function getRaw(raw: Prisma.JsonValue | null): Record<string, unknown> {
  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw)
  ) {
    return raw as Record<string, unknown>;
  }

  return {};
}

function getPaymentStatus(
  paidAmount: number,
  totalAmount: number,
  pendingType: PaymentType | null
): string {
  if (paidAmount >= totalAmount) return "PAID";
  if (paidAmount > 0) return "DP_PAID";

  if (pendingType === "DP") return "DP_PENDING";
  if (pendingType === "FULL") return "FULL_PENDING";

  return "UNPAID";
}

export async function POST(req: Request) {
  try {
    // =====================================================
    // 1. VALIDASI LOGIN
    // =====================================================
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    // =====================================================
    // 2. VALIDASI INPUT
    // =====================================================
    const body = await req.json();

    const bookingId = body.bookingId;
    const paymentType = body.paymentType ?? "FULL";

    if (
      typeof bookingId !== "string" ||
      !bookingId.trim() ||
      !["DP", "FULL"].includes(paymentType)
    ) {
      return NextResponse.json(
        { error: "Data pembayaran tidak valid." },
        { status: 400 }
      );
    }

    const selectedPaymentType = paymentType as PaymentType;

    // =====================================================
    // 3. KONFIGURASI MIDTRANS
    // =====================================================
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    const clientKey = process.env.MIDTRANS_CLIENT_KEY;
    const appUrl = process.env.APP_URL;

    if (!serverKey || !clientKey || !appUrl) {
      console.error(
        "MIDTRANS_SERVER_KEY, MIDTRANS_CLIENT_KEY, atau APP_URL belum diatur."
      );

      return NextResponse.json(
        { error: "Konfigurasi pembayaran belum lengkap." },
        { status: 500 }
      );
    }

    const snap = new midtransClient.Snap({
      isProduction: false,
      serverKey,
      clientKey,
    });

    // =====================================================
    // 4. AMBIL DATA BOOKING
    // =====================================================
    const booking = await prisma.booking.findUnique({
      where: {
        id: bookingId,
      },
      include: {
        user: true,
        field: true,
      },
    });

    if (!booking) {
      return NextResponse.json(
        { error: "Booking tidak ditemukan." },
        { status: 404 }
      );
    }

    // Pastikan booking milik pengguna yang sedang login.
    if (booking.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Kamu tidak memiliki akses ke booking ini." },
        { status: 403 }
      );
    }

    // Booking yang dibatalkan atau ditolak tidak bisa dibayar.
    if (
      ["CANCELED", "REJECTED"].includes(booking.status)
    ) {
      return NextResponse.json(
        {
          error:
            "Booking yang dibatalkan atau ditolak tidak dapat dibayar.",
        },
        { status: 400 }
      );
    }

    // Booking baru PENDING maupun APPROVED dapat dibayar.
    // Ini sesuai alur halaman booking yang langsung membuka Midtrans.
    if (
      !["PENDING", "APPROVED"].includes(booking.status)
    ) {
      return NextResponse.json(
        { error: "Status booking tidak memungkinkan pembayaran." },
        { status: 400 }
      );
    }

    // =====================================================
    // 5. HITUNG HARGA DARI DATABASE
    // =====================================================
    const originalPrice =
      booking.originalPrice ?? booking.field.price;

    if (
      !Number.isSafeInteger(originalPrice) ||
      originalPrice <= 0
    ) {
      return NextResponse.json(
        { error: "Harga lapangan tidak valid." },
        { status: 400 }
      );
    }

    // Gunakan snapshot harga yang tersimpan saat booking dibuat.
    const discount =
      booking.discountAmount ??
      (
        booking.totalAmount !== null
          ? originalPrice - booking.totalAmount
          : booking.user.isMember
            ? Math.round(originalPrice * 0.1)
            : 0
      );

    const totalAmount =
      booking.totalAmount ??
      originalPrice - discount;

    const dpAmount =
      booking.dpAmount ??
      Math.round(totalAmount * 0.3);

    if (
      !Number.isSafeInteger(discount) ||
      discount < 0 ||
      discount >= originalPrice ||
      !Number.isSafeInteger(totalAmount) ||
      totalAmount <= 0 ||
      !Number.isSafeInteger(dpAmount) ||
      dpAmount <= 0 ||
      dpAmount >= totalAmount
    ) {
      return NextResponse.json(
        { error: "Rincian pembayaran tidak valid." },
        { status: 400 }
      );
    }

    // =====================================================
    // 6. PERIKSA TRANSAKSI PENDING KE MIDTRANS
    // =====================================================
    const pendingTransactions =
      await prisma.transaction.findMany({
        where: {
          bookingId: booking.id,
          status: "pending",
        },
        orderBy: {
          createdAt: "desc",
        },
      });

    for (const oldTransaction of pendingTransactions) {
      const oldType = getPaymentType(oldTransaction.orderId);

      // Lewati transaksi yang bukan milik SportBook.
      if (!oldType) continue;

      try {
        const midtransStatus =
          (await snap.transaction.status(
            oldTransaction.orderId
          )) as MidtransStatus;

        const currentStatus =
          midtransStatus.transaction_status;

        // Pastikan nominal dari Midtrans sesuai database.
        if (midtransStatus.gross_amount !== undefined) {
          const midtransAmount = Number(
            midtransStatus.gross_amount
          );

          if (
            !Number.isSafeInteger(midtransAmount) ||
            midtransAmount !== oldTransaction.grossAmount
          ) {
            console.error(
              "Nominal transaksi tidak cocok:",
              oldTransaction.orderId
            );

            return NextResponse.json(
              {
                error:
                  "Nominal transaksi tidak cocok. Hubungi administrator.",
              },
              { status: 409 }
            );
          }
        }

        const successful = isSuccessful(midtransStatus);

        const failed = [
          "expire",
          "cancel",
          "deny",
        ].includes(currentStatus);

        // Perbarui transaksi jika berhasil atau gagal.
        if (successful || failed) {
          const oldRaw = getRaw(oldTransaction.raw);

          await prisma.transaction.update({
            where: {
              id: oldTransaction.id,
            },
            data: {
              status: currentStatus,
              paymentType:
                midtransStatus.payment_type ??
                oldTransaction.paymentType,
              raw: {
                ...oldRaw,
                lastStatusCheck: midtransStatus,
              } as Prisma.InputJsonValue,
            },
          });
        }
      } catch (error) {
        // Jika Midtrans tidak dapat dihubungi,
        // jangan langsung menganggap transaksi gagal.
        console.error(
          "Gagal memeriksa transaksi:",
          oldTransaction.orderId,
          error
        );
      }
    }

    // =====================================================
    // 7. HITUNG TOTAL PEMBAYARAN YANG BENAR-BENAR BERHASIL
    // =====================================================
    const transactions = await prisma.transaction.findMany({
      where: {
        bookingId: booking.id,
        status: {
          in: ["settlement", "capture"],
        },
      },
      select: {
        id: true,
        orderId: true,
        grossAmount: true,
      },
    });

    const successfulTransactions = transactions.filter(
      (transaction) =>
        getPaymentType(transaction.orderId) !== null
    );

    const paidAmount = successfulTransactions.reduce(
      (sum, transaction) =>
        sum + (transaction.grossAmount ?? 0),
      0
    );

    if (
      !Number.isSafeInteger(paidAmount) ||
      paidAmount < 0 ||
      paidAmount > totalAmount
    ) {
      return NextResponse.json(
        {
          error:
            "Total pembayaran tidak valid atau melebihi tagihan. Hubungi administrator.",
        },
        { status: 409 }
      );
    }

    const remainingAmount = totalAmount - paidAmount;

    // =====================================================
    // 8. PERIKSA TRANSAKSI PENDING YANG MASIH AKTIF
    // =====================================================
    const stillPending = await prisma.transaction.findMany({
      where: {
        bookingId: booking.id,
        status: "pending",
      },
      orderBy: {
        createdAt: "desc",
      },
      select: {
        id: true,
        orderId: true,
      },
    });

    const activeSportBookPending = stillPending.filter(
      (transaction) =>
        getPaymentType(transaction.orderId) !== null
    );

    const latestPending = activeSportBookPending[0];

    const pendingType = latestPending
      ? getPaymentType(latestPending.orderId)
      : null;

    const paymentStatus = getPaymentStatus(
      paidAmount,
      totalAmount,
      pendingType
    );

    // Sinkronkan data booking berdasarkan transaksi Midtrans.
    await prisma.booking.update({
      where: {
        id: booking.id,
      },
      data: {
        originalPrice,
        discountAmount: discount,
        totalAmount,
        dpAmount,
        paidAmount,
        paymentStatus,
        ...(remainingAmount === 0
          ? { status: "PAID" }
          : {}),
      },
    });

    // =====================================================
    // 9. CEK APAKAH BOOKING SUDAH LUNAS
    // =====================================================
    if (remainingAmount === 0) {
      return NextResponse.json(
        {
          error: "Booking ini sudah lunas.",
          paidAmount,
          remainingAmount: 0,
          paymentStatus: "PAID",
        },
        { status: 409 }
      );
    }

    // DP tidak boleh dibayar dua kali.
    if (
      selectedPaymentType === "DP" &&
      paidAmount > 0
    ) {
      return NextResponse.json(
        {
          error:
            "DP sudah dibayar. Pilih FULL untuk melunasi sisa tagihan.",
          paidAmount,
          remainingAmount,
          paymentStatus,
        },
        { status: 409 }
      );
    }

    // =====================================================
    // 10. CEGAH TRANSAKSI GANDA
    // =====================================================
    if (activeSportBookPending.length > 0) {
      const sameType = activeSportBookPending.find(
        (transaction) =>
          getPaymentType(transaction.orderId) ===
          selectedPaymentType
      );

      // Jika transaksi dengan jenis sama masih pending,
      // gunakan token lama jika masih tersedia.
      if (sameType) {
        const existingTransaction =
          await prisma.transaction.findUnique({
            where: {
              orderId: sameType.orderId,
            },
          });

        const existingRaw = getRaw(
          existingTransaction?.raw ?? null
        );

        const savedToken = existingRaw.snapToken;
        const savedUrl = existingRaw.paymentUrl;

        if (
          typeof savedToken === "string" &&
          savedToken.length > 0
        ) {
          return NextResponse.json({
            success: true,
            token: savedToken,
            paymentUrl:
              typeof savedUrl === "string"
                ? savedUrl
                : null,
            orderId: sameType.orderId,
            paymentType: selectedPaymentType,
            amount: existingTransaction?.grossAmount,
            totalAmount,
            dpAmount,
            paidAmount,
            remainingAmount,
            paymentStatus,
            reused: true,
          });
        }
      }

      return NextResponse.json(
        {
          error:
            "Masih ada transaksi pembayaran yang aktif. Selesaikan atau tunggu status transaksi tersebut terlebih dahulu.",
          paymentStatus,
          paidAmount,
          remainingAmount,
        },
        { status: 409 }
      );
    }

    // =====================================================
    // 11. HITUNG NOMINAL PEMBAYARAN
    // =====================================================
    // DP = 30% dari total setelah diskon.
    // FULL = sisa tagihan yang belum dibayar.
    const amount =
      selectedPaymentType === "DP"
        ? dpAmount
        : remainingAmount;

    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      return NextResponse.json(
        { error: "Nominal pembayaran tidak valid." },
        { status: 400 }
      );
    }

    // =====================================================
    // 12. BUAT ORDER ID
    // =====================================================
    const orderId = [
      "SPORTBOOK",
      booking.id,
      selectedPaymentType,
      randomUUID().slice(0, 8),
    ].join("-");

    // =====================================================
    // 13. BUAT PARAMETER MIDTRANS
    // =====================================================
    const parameter = {
      transaction_details: {
        order_id: orderId,
        gross_amount: amount,
      },

      customer_details: {
        first_name: booking.user.name || "User",
        email: booking.user.email,
      },

      item_details: [
        {
          id: booking.fieldId,
          name:
            selectedPaymentType === "DP"
              ? `DP 30% - ${booking.field.name}`
              : `Pelunasan - ${booking.field.name}`,
          price: amount,
          quantity: 1,
        },
      ],

      callbacks: {
        finish: new URL(
          "/dashboard/history",
          appUrl
        ).toString(),
      },
    };

    // =====================================================
    // 14. BUAT TRANSAKSI MIDTRANS
    // =====================================================
    const midtransTransaction =
      await snap.createTransaction(parameter);

    if (!midtransTransaction.token) {
      throw new Error(
        "Midtrans tidak mengembalikan token pembayaran."
      );
    }

    // =====================================================
    // 15. SIMPAN TRANSAKSI DAN TOKEN
    // =====================================================
    await prisma.$transaction([
      prisma.transaction.create({
        data: {
          orderId,
          status: "pending",
          paymentType: selectedPaymentType,
          grossAmount: amount,
          bookingId: booking.id,

          raw: {
            paymentPurpose: selectedPaymentType,
            bookingId: booking.id,
            originalPrice,
            discountAmount: discount,
            totalAmount,
            dpAmount,
            paidAmount,
            remainingBeforePayment: remainingAmount,
            amount,
            snapToken: midtransTransaction.token,
            paymentUrl: midtransTransaction.redirect_url,
          },
        },
      }),

      prisma.booking.update({
        where: {
          id: booking.id,
        },
        data: {
          paymentMethod: "MIDTRANS",
          originalPrice,
          discountAmount: discount,
          totalAmount,
          dpAmount,
          paidAmount,
          paymentStatus:
            selectedPaymentType === "DP"
              ? "DP_PENDING"
              : "FULL_PENDING",
        },
      }),
    ]);

    console.log("Transaksi SportBook berhasil dibuat:", {
      bookingId: booking.id,
      orderId,
      paymentType: selectedPaymentType,
      originalPrice,
      discount,
      totalAmount,
      dpAmount,
      paidAmount,
      remainingAmount,
      amount,
    });

    // =====================================================
    // 16. KIRIM RESPONS KE HALAMAN BOOKING
    // =====================================================
    return NextResponse.json({
      success: true,
      token: midtransTransaction.token,
      paymentUrl: midtransTransaction.redirect_url,
      orderId,
      paymentType: selectedPaymentType,
      originalPrice,
      discount,
      totalAmount,
      dpAmount,
      paidAmount,
      amount,
      remainingAfterPayment: remainingAmount - amount,
      remainingAmount,
      paymentStatus:
        selectedPaymentType === "DP"
          ? "DP_PENDING"
          : "FULL_PENDING",
      isMember: booking.user.isMember,
      reused: false,
    });
  } catch (error: unknown) {
    console.error("Midtrans Snap error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal membuat transaksi pembayaran.",
      },
      { status: 500 }
    );
  }
}
