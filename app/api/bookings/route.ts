
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { Prisma } from "@prisma/client";

export const runtime = "nodejs";

// =========================================================
// HELPER: Validasi tanggal YYYY-MM-DD
// =========================================================
function getBookingDate(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }

  const result = new Date(`${date}T00:00:00.000Z`);

  if (
    Number.isNaN(result.getTime()) ||
    result.toISOString().slice(0, 10) !== date
  ) {
    return null;
  }

  return result;
}

// =========================================================
// GET: Ambil daftar booking (ADMIN)
// Filter status, tanggal, dan userId
// =========================================================
export async function GET(req: Request) {
  try {
    // 1. Validasi sesi
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    // 2. Validasi role admin
    const role = (
      session.user as typeof session.user & {
        role?: string;
      }
    ).role?.toUpperCase();

    if (role !== "ADMIN") {
      return NextResponse.json(
        {
          error:
            "Kamu tidak memiliki akses ke daftar booking admin.",
        },
        { status: 403 }
      );
    }

    // 3. Ambil parameter filter
    const { searchParams } = new URL(req.url);

    const statusParam = (
      searchParams.get("status") || "PENDING"
    ).toUpperCase();

    const dateParam = searchParams.get("date");
    const userIdParam = searchParams.get("userId");

    const allowedStatuses = [
      "PENDING",
      "APPROVED",
      "REJECTED",
      "CANCELED",
      "PAID",
      "ALL",
    ];

    if (!allowedStatuses.includes(statusParam)) {
      return NextResponse.json(
        { error: "Filter status tidak valid." },
        { status: 400 }
      );
    }

    // 4. Susun filter Prisma
    const where: Prisma.BookingWhereInput = {};

    if (statusParam !== "ALL") {
      where.status =
        statusParam as Prisma.BookingWhereInput["status"];
    }

    if (userIdParam) {
      where.userId = userIdParam;
    }

    // 5. Filter tanggal
    if (dateParam) {
      const bookingDate = getBookingDate(dateParam);

      if (!bookingDate) {
        return NextResponse.json(
          { error: "Format tanggal tidak valid." },
          { status: 400 }
        );
      }

      const nextDate = new Date(bookingDate);
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);

      where.date = {
        gte: bookingDate,
        lt: nextDate,
      };
    }

    // 6. Ambil data booking
    const bookings = await prisma.booking.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },

        field: {
          select: {
            id: true,
            name: true,
            price: true,
          },
        },

        transactions: {
          select: {
            id: true,
            orderId: true,
            status: true,
            paymentType: true,
            grossAmount: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: {
            createdAt: "desc",
          },
        },
      },

      orderBy: {
        createdAt: "desc",
      },
    });

    // 7. Hitung sisa pembayaran
    const result = bookings.map((booking) => {
      const originalPrice =
        booking.originalPrice ?? booking.field.price;

      const discountAmount =
        booking.discountAmount ?? 0;

      const totalAmount =
        booking.totalAmount ??
        Math.max(0, originalPrice - discountAmount);

      const paidAmount = booking.paidAmount ?? 0;

      const remainingAmount = Math.max(
        0,
        totalAmount - paidAmount
      );

      return {
        ...booking,
        originalPrice,
        discountAmount,
        totalAmount,
        dpAmount: booking.dpAmount,
        paidAmount,
        remainingAmount,
      };
    });

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("GET /api/bookings error:", error);

    return NextResponse.json(
      { error: "Gagal mengambil daftar booking." },
      { status: 500 }
    );
  }
}

// =========================================================
// POST: Buat booking baru (USER)
//
// - Harga dihitung dari database.
// - Diskon member 10%.
// - DP 30% dari total setelah diskon.
// - Booking baru berstatus PENDING.
// - Pembayaran diproses melalui Midtrans Snap.
// =========================================================
export async function POST(req: Request) {
  try {
    // 1. Validasi sesi pengguna
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    // 2. Validasi input
    const body = await req.json();

    const {
      fieldId,
      date,
      timeStart,
      timeEnd,
    } = body;

    if (
      typeof fieldId !== "string" ||
      typeof date !== "string" ||
      typeof timeStart !== "string" ||
      typeof timeEnd !== "string" ||
      !fieldId.trim()
    ) {
      return NextResponse.json(
        { error: "Data booking tidak lengkap." },
        { status: 400 }
      );
    }

    // 3. Validasi tanggal
    const bookingDate = getBookingDate(date);

    if (!bookingDate) {
      return NextResponse.json(
        { error: "Tanggal booking tidak valid." },
        { status: 400 }
      );
    }

    // 4. Validasi jam
    const validTime = /^([01]\d|2[0-3]):([0-5]\d)$/;

    if (
      !validTime.test(timeStart) ||
      !validTime.test(timeEnd) ||
      timeStart >= timeEnd
    ) {
      return NextResponse.json(
        { error: "Jam booking tidak valid." },
        { status: 400 }
      );
    }

    // 5. Ambil data lapangan
    const field = await prisma.field.findUnique({
      where: {
        id: fieldId,
      },
      select: {
        id: true,
        name: true,
        price: true,
      },
    });

    if (!field) {
      return NextResponse.json(
        { error: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    // 6. Ambil status member dari database
    const user = await prisma.user.findUnique({
      where: {
        id: session.user.id,
      },
      select: {
        id: true,
        isMember: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Data pengguna tidak ditemukan." },
        { status: 404 }
      );
    }

    // 7. Hitung harga di server
    const originalPrice = field.price;

    if (
      !Number.isSafeInteger(originalPrice) ||
      originalPrice <= 0
    ) {
      return NextResponse.json(
        { error: "Harga lapangan tidak valid." },
        { status: 400 }
      );
    }

    // Diskon member 10%
    const discountAmount = user.isMember
      ? Math.round(originalPrice * 0.1)
      : 0;

    // Total setelah diskon
    const totalAmount = originalPrice - discountAmount;

    // DP 30% dari total setelah diskon
    const dpAmount = Math.round(totalAmount * 0.3);

    if (
      !Number.isSafeInteger(totalAmount) ||
      totalAmount <= 0 ||
      !Number.isSafeInteger(dpAmount) ||
      dpAmount <= 0 ||
      dpAmount >= totalAmount
    ) {
      return NextResponse.json(
        { error: "Rincian harga dan DP tidak valid." },
        { status: 400 }
      );
    }

    // 8. Cek bentrok dan simpan booking
    const booking = await prisma.$transaction(
      async (tx) => {
        const overlap = await tx.booking.findFirst({
          where: {
            fieldId,
            date: bookingDate,

            // PENDING dan APPROVED mengunci jadwal.
            // REJECTED dan CANCELED tidak mengunci jadwal.
            status: {
              notIn: ["REJECTED", "CANCELED"],
            },

            timeStart: {
              lt: timeEnd,
            },

            timeEnd: {
              gt: timeStart,
            },
          },

          select: {
            id: true,
            status: true,
            timeStart: true,
            timeEnd: true,
          },
        });

        if (overlap) {
          throw new Error("BOOKING_TIME_CONFLICT");
        }

        // 9. Simpan booking beserta snapshot harga
        const newBooking = await tx.booking.create({
          data: {
            userId: session.user.id,
            fieldId,
            date: bookingDate,
            timeStart,
            timeEnd,

            paymentMethod: "MIDTRANS",
            status: "PENDING",

            originalPrice,
            discountAmount,
            totalAmount,
            dpAmount,

            paidAmount: 0,
            paymentStatus: "UNPAID",
          },

          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },

            field: {
              select: {
                id: true,
                name: true,
                price: true,
              },
            },
          },
        });

        return newBooking;
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    // 10. Log booking
    console.log("Booking berhasil dibuat:", {
      bookingId: booking.id,
      userId: booking.userId,
      fieldId: booking.fieldId,
      originalPrice,
      discountAmount,
      totalAmount,
      dpAmount,
      paidAmount: 0,
      paymentStatus: booking.paymentStatus,
    });

    // 11. Respons ke halaman booking
    return NextResponse.json(
      {
        success: true,
        message: "Booking berhasil dibuat.",

        id: booking.id,
        status: booking.status,
        paymentStatus: booking.paymentStatus,

        originalPrice,
        discountAmount,
        totalAmount,
        dpAmount,
        paidAmount: 0,
        remainingAmount: totalAmount,

        booking,
      },
      { status: 201 }
    );
  } catch (error) {
    // 12. Jadwal bentrok
    if (
      error instanceof Error &&
      error.message === "BOOKING_TIME_CONFLICT"
    ) {
      return NextResponse.json(
        {
          error:
            "Waktu tersebut sudah dibooking orang lain. Silakan pilih jam lain.",
        },
        { status: 409 }
      );
    }

    // 13. Konflik transaksi database
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return NextResponse.json(
        {
          error:
            "Jadwal sedang diproses pengguna lain. Silakan periksa kembali ketersediaan jam.",
        },
        { status: 409 }
      );
    }

    console.error("POST /api/bookings error:", error);

    return NextResponse.json(
      { error: "Gagal membuat booking." },
      { status: 500 }
    );
  }
}
