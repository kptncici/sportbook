
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import midtransClient from "midtrans-client";

import { prisma } from "@/lib/prisma";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

export const runtime = "nodejs";

type MidtransResponse = {
  token?: string;
  redirect_url?: string;
};

function getRaw(
  raw: Prisma.JsonValue | null
): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }

  return {};
}

export async function POST(req: Request) {
  let reservedTransactionId: string | null = null;
  let reservedExtensionId: string | null = null;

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
    const extensionId = body.extensionId;

    if (
      typeof extensionId !== "string" ||
      !extensionId.trim()
    ) {
      return NextResponse.json(
        { error: "ID perpanjangan tidak valid." },
        { status: 400 }
      );
    }

    // =====================================================
    // 3. KONFIGURASI MIDTRANS
    // =====================================================
    const serverKey = process.env.MIDTRANS_SERVER_KEY;
    const clientKey = process.env.MIDTRANS_CLIENT_KEY;
    const appUrl = process.env.APP_URL;

    if (!serverKey || !clientKey || !appUrl) {
      console.error(
        "Konfigurasi Midtrans atau APP_URL belum lengkap."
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
    // 4. AMBIL DATA PERPANJANGAN
    // =====================================================
    const now = new Date();

    const extension = await prisma.bookingExtension.findUnique({
      where: {
        id: extensionId,
      },
      include: {
        booking: {
          include: {
            user: true,
            field: true,
          },
        },
        transaction: true,
      },
    });

    if (!extension) {
      return NextResponse.json(
        { error: "Permintaan perpanjangan tidak ditemukan." },
        { status: 404 }
      );
    }

    const booking = extension.booking;

    // Pastikan perpanjangan milik pengguna login.
    if (booking.userId !== session.user.id) {
      return NextResponse.json(
        { error: "Kamu tidak memiliki akses ke perpanjangan ini." },
        { status: 403 }
      );
    }

    // =====================================================
    // 5. VALIDASI STATUS BOOKING
    // =====================================================
    if (!["APPROVED", "PAID"].includes(booking.status)) {
      return NextResponse.json(
        {
          error:
            "Booking harus sudah disetujui sebelum perpanjangan dibayar.",
        },
        { status: 400 }
      );
    }

    // =====================================================
    // 6. VALIDASI STATUS PERPANJANGAN
    // =====================================================
    if (extension.status === "PAID") {
      return NextResponse.json(
        { error: "Perpanjangan ini sudah dibayar." },
        { status: 409 }
      );
    }

    if (extension.status !== "PENDING_PAYMENT") {
      return NextResponse.json(
        {
          error:
            "Permintaan perpanjangan tidak lagi menunggu pembayaran. Silakan ajukan perpanjangan baru.",
        },
        { status: 409 }
      );
    }

    if (
      !extension.expiresAt ||
      extension.expiresAt.getTime() <= now.getTime()
    ) {
      await prisma.bookingExtension.updateMany({
        where: {
          id: extension.id,
          status: "PENDING_PAYMENT",
        },
        data: {
          status: "EXPIRED",
          paymentStatus: "EXPIRED",
        },
      });

      return NextResponse.json(
        {
          error:
            "Waktu pembayaran perpanjangan sudah habis. Silakan ajukan kembali.",
        },
        { status: 410 }
      );
    }

    // =====================================================
    // 7. VALIDASI NOMINAL
    // =====================================================
    const amount = extension.additionalAmount;

    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      extension.additionalMinutes !== 60
    ) {
      return NextResponse.json(
        { error: "Rincian biaya perpanjangan tidak valid." },
        { status: 400 }
      );
    }

    // =====================================================
    // 8. CEK TRANSAKSI YANG SUDAH ADA
    // =====================================================
    const existingTransaction =
      await prisma.transaction.findUnique({
        where: {
          extensionId: extension.id,
        },
      });

    if (existingTransaction) {
      const existingRaw = getRaw(existingTransaction.raw);

      const savedToken = existingRaw.snapToken;
      const savedUrl = existingRaw.paymentUrl;

      // Gunakan token lama jika transaksi masih pending.
      if (
        existingTransaction.status === "pending" &&
        typeof savedToken === "string" &&
        savedToken.length > 0
      ) {
        return NextResponse.json({
          success: true,
          message: "Menggunakan transaksi perpanjangan yang masih aktif.",
          token: savedToken,
          paymentUrl:
            typeof savedUrl === "string" ? savedUrl : null,
          orderId: existingTransaction.orderId,
          extensionId: extension.id,
          amount: existingTransaction.grossAmount,
          reused: true,
        });
      }

      return NextResponse.json(
        {
          error:
            "Transaksi perpanjangan sudah pernah dibuat atau sedang diproses. Periksa status pembayaran terlebih dahulu.",
        },
        { status: 409 }
      );
    }

    // =====================================================
    // 9. BUAT ORDER ID DAN RESERVASI TRANSAKSI LOKAL
    // =====================================================
    const orderId = [
      "SPORTBOOK",
      "EXT",
      extension.id,
      randomUUID().slice(0, 8),
    ].join("-");

    const localTransaction = await prisma.transaction.create({
      data: {
        orderId,
        status: "pending",
        paymentType: "EXTENSION",
        grossAmount: amount,
        bookingId: booking.id,
        extensionId: extension.id,
        raw: {
          paymentPurpose: "EXTENSION",
          bookingId: booking.id,
          extensionId: extension.id,
          amount,
          additionalMinutes: extension.additionalMinutes,
          oldTimeEnd: extension.oldTimeEnd,
          newTimeEnd: extension.newTimeEnd,
        },
      },
    });

    reservedTransactionId = localTransaction.id;
    reservedExtensionId = extension.id;

    // =====================================================
    // 10. PARAMETER MIDTRANS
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
          name: `Perpanjangan 60 Menit - ${booking.field.name}`,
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
    // 11. BUAT TRANSAKSI MIDTRANS
    // =====================================================
    let midtransTransaction: MidtransResponse;

    try {
      midtransTransaction =
        (await snap.createTransaction(
          parameter
        )) as MidtransResponse;
    } catch (midtransError) {
      // Jika Midtrans gagal membuat transaksi,
      // batalkan permintaan agar slot tidak tertahan.
      await prisma.$transaction([
        prisma.transaction.update({
          where: {
            id: localTransaction.id,
          },
          data: {
            status: "failed",
            raw: {
              paymentPurpose: "EXTENSION",
              extensionId: extension.id,
              error:
                midtransError instanceof Error
                  ? midtransError.message
                  : "Midtrans gagal membuat transaksi.",
            },
          },
        }),

        prisma.bookingExtension.updateMany({
          where: {
            id: extension.id,
            status: "PENDING_PAYMENT",
          },
          data: {
            status: "CANCELED",
            paymentStatus: "FAILED",
          },
        }),
      ]);

      reservedTransactionId = null;
      reservedExtensionId = null;

      throw midtransError;
    }

    if (!midtransTransaction.token) {
      throw new Error(
        "Midtrans tidak mengembalikan token pembayaran."
      );
    }

    // =====================================================
    // 12. SIMPAN TOKEN MIDTRANS
    // =====================================================
    const previousRaw = getRaw(localTransaction.raw);

    await prisma.transaction.update({
      where: {
        id: localTransaction.id,
      },
      data: {
        raw: {
          ...previousRaw,
          snapToken: midtransTransaction.token,
          paymentUrl: midtransTransaction.redirect_url ?? null,
          midtransCreatedAt: new Date().toISOString(),
        } as Prisma.InputJsonValue,
      },
    });

    // =====================================================
    // 13. RESPONS
    // =====================================================
    console.log("Transaksi perpanjangan berhasil dibuat:", {
      bookingId: booking.id,
      extensionId: extension.id,
      orderId,
      amount,
      additionalMinutes: extension.additionalMinutes,
    });

    return NextResponse.json({
      success: true,
      message: "Transaksi pembayaran perpanjangan berhasil dibuat.",
      token: midtransTransaction.token,
      paymentUrl: midtransTransaction.redirect_url ?? null,
      orderId,
      extensionId: extension.id,
      bookingId: booking.id,
      amount,
      additionalMinutes: extension.additionalMinutes,
      oldTimeEnd: extension.oldTimeEnd,
      newTimeEnd: extension.newTimeEnd,
      expiresAt: extension.expiresAt,
      reused: false,
    });
  } catch (error: unknown) {
    console.error("Midtrans extension payment error:", error);

    // Jika transaksi lokal sudah dibuat tetapi proses
    // pembuatan Snap gagal, tandai gagal dan lepaskan slot.
    if (reservedTransactionId && reservedExtensionId) {
      try {
        await prisma.$transaction([
          prisma.transaction.update({
            where: {
              id: reservedTransactionId,
            },
            data: {
              status: "failed",
            },
          }),

          prisma.bookingExtension.updateMany({
            where: {
              id: reservedExtensionId,
              status: "PENDING_PAYMENT",
            },
            data: {
              status: "CANCELED",
              paymentStatus: "FAILED",
            },
          }),
        ]);
      } catch (cleanupError) {
        console.error(
          "Gagal membersihkan transaksi perpanjangan:",
          cleanupError
        );
      }
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error:
            "Transaksi perpanjangan sedang dibuat oleh proses lain. Silakan periksa kembali.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal membuat pembayaran perpanjangan.",
      },
      { status: 500 }
    );
  }
}
