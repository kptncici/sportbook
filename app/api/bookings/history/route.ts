
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { Prisma } from "@prisma/client";

export const runtime = "nodejs";

// =========================================================
// HELPER: Validasi tanggal YYYY-MM-DD
// =========================================================
function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

// =========================================================
// GET: Riwayat booking pengguna
// GET /api/bookings/history
// =========================================================
export async function GET(req: Request) {
  try {
    // 1. Pastikan pengguna sudah login.
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    // 2. Ambil parameter filter.
    const { searchParams } = new URL(req.url);

    const search =
      searchParams.get("search")?.trim() ?? "";

    const status =
      searchParams.get("status")?.trim().toUpperCase() ?? "";

    const from =
      searchParams.get("from")?.trim() ?? "";

    const to =
      searchParams.get("to")?.trim() ?? "";

    // 3. Validasi status.
    const allowedStatuses = [
      "PENDING",
      "APPROVED",
      "REJECTED",
      "CANCELED",
      "PAID",
    ];

    if (status && !allowedStatuses.includes(status)) {
      return NextResponse.json(
        { error: "Filter status booking tidak valid." },
        { status: 400 }
      );
    }

    // 4. Filter berdasarkan pengguna login.
    const where: Prisma.BookingWhereInput = {
      userId: session.user.id,
    };

    if (status) {
      where.status = status as Prisma.BookingWhereInput["status"];
    }

    // 5. Filter tanggal.
    if (from || to) {
      const dateFilter: Prisma.DateTimeFilter = {};

      if (from) {
        const startDate = parseDate(from);

        if (!startDate) {
          return NextResponse.json(
            { error: "Format tanggal awal tidak valid." },
            { status: 400 }
          );
        }

        dateFilter.gte = startDate;
      }

      if (to) {
        const endDate = parseDate(to);

        if (!endDate) {
          return NextResponse.json(
            { error: "Format tanggal akhir tidak valid." },
            { status: 400 }
          );
        }

        // Batas akhir hari berikutnya secara eksklusif.
        const nextDay = new Date(endDate);
        nextDay.setUTCDate(nextDay.getUTCDate() + 1);

        dateFilter.lt = nextDay;
      }

      if (
        dateFilter.gte &&
        dateFilter.lt &&
        dateFilter.gte >= dateFilter.lt
      ) {
        return NextResponse.json(
          {
            error:
              "Tanggal awal tidak boleh melewati tanggal akhir.",
          },
          { status: 400 }
        );
      }

      where.date = dateFilter;
    }

    // 6. Pencarian nama lapangan.
    if (search) {
      where.field = {
        is: {
          name: {
            contains: search,
            mode: "insensitive",
          },
        },
      };
    }

    // 7. Ambil data booking beserta lapangan dan transaksi.
    const bookings = await prisma.booking.findMany({
      where,
      include: {
        field: {
          select: {
            id: true,
            name: true,
            location: true,
            price: true,
            image: true,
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

    // 8. Kembalikan data riwayat.
    // Nominal dan status pembayaran berasal dari database.
    const result = bookings.map((booking) => {
      const totalAmount =
        booking.totalAmount ??
        Math.max(
          0,
          (booking.originalPrice ?? booking.field.price) -
            booking.discountAmount
        );

      const paidAmount = booking.paidAmount ?? 0;

      const remainingAmount = Math.max(
        0,
        totalAmount - paidAmount
      );

      return {
        ...booking,
        totalAmount,
        paidAmount,
        remainingAmount,
        isPaid: remainingAmount === 0 && totalAmount > 0,
        transactions: booking.transactions,
      };
    });

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error(
      "GET /api/bookings/history error:",
      error
    );

    return NextResponse.json(
      {
        error: "Gagal mengambil riwayat booking.",
      },
      { status: 500 }
    );
  }
}
