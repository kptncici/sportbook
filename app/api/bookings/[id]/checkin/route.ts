
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  req: Request,
  context: Context
) {
  try {
    // =====================================
    // 1. AUTENTIKASI ADMIN
    // =====================================
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json(
        { success: false, error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    const sessionUser = session.user as {
      id?: string;
      role?: string;
    };

    if (sessionUser.role !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "Hanya admin yang dapat melakukan check-in." },
        { status: 403 }
      );
    }

    // =====================================
    // 2. AMBIL ID BOOKING DARI URL
    // =====================================
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "ID booking wajib diisi." },
        { status: 400 }
      );
    }

    // =====================================
    // 3. CARI DATA BOOKING
    // =====================================
    const booking = await prisma.booking.findUnique({
      where: { id },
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
            type: true,
            location: true,
          },
        },
      },
    });

    if (!booking) {
      return NextResponse.json(
        { success: false, error: "Booking tidak ditemukan." },
        { status: 404 }
      );
    }

    // =====================================
    // 4. PERIKSA STATUS BOOKING
    // =====================================
    if (booking.checkedIn) {
      return NextResponse.json(
        {
          success: false,
          error: "Booking ini sudah pernah di-check-in.",
          booking,
        },
        { status: 409 }
      );
    }

    if (booking.status !== "APPROVED") {
      return NextResponse.json(
        {
          success: false,
          error: "Booking belum disetujui oleh admin.",
          booking,
        },
        { status: 400 }
      );
    }

    // =====================================
    // 5. PROSES CHECK-IN SECARA ATOMIK
    // =====================================
    const updated = await prisma.booking.updateMany({
      where: {
        id,
        checkedIn: false,
        status: "APPROVED",
      },
      data: {
        checkedIn: true,
      },
    });

    // Mencegah dua scanner memproses booking
    // yang sama secara bersamaan.
    if (updated.count === 0) {
      const latestBooking = await prisma.booking.findUnique({
        where: { id },
      });

      return NextResponse.json(
        {
          success: false,
          error: latestBooking?.checkedIn
            ? "Booking sudah di-check-in sebelumnya."
            : "Booking tidak dapat diproses. Periksa kembali status booking.",
        },
        { status: 409 }
      );
    }

    // =====================================
    // 6. AMBIL DATA TERBARU
    // =====================================
    const updatedBooking = await prisma.booking.findUnique({
      where: { id },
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
            type: true,
            location: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      message: "Check-in berhasil!",
      booking: updatedBooking,
    });
  } catch (error) {
    console.error("CHECK-IN ERROR:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Terjadi kesalahan saat memproses check-in.",
      },
      { status: 500 }
    );
  }
}
