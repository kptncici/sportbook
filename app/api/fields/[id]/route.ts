
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type Context = {
  params: Promise<{ id: string }>;
};

// Mengubah format fasilitas agar konsisten untuk frontend
function formatField(field: any) {
  if (!field) return null;

  return {
    ...field,
    facilities: field.facilities
      ? field.facilities.split(",").map((item: string) => item.trim()).filter(Boolean)
      : [],
  };
}

// GET: Ambil satu lapangan
export async function GET(
  req: Request,
  context: Context
) {
  try {
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { message: "ID lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const field = await prisma.field.findUnique({
      where: { id },
    });

    if (!field) {
      return NextResponse.json(
        { message: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json(formatField(field));
  } catch (error) {
    console.error("GET FIELD ERROR:", error);

    return NextResponse.json(
      { message: "Gagal mengambil data lapangan." },
      { status: 500 }
    );
  }
}

// PUT: Update lapangan
export async function PUT(
  req: Request,
  context: Context
) {
  try {
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { message: "ID lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const body = await req.json();

    const existingField = await prisma.field.findUnique({
      where: { id },
    });

    if (!existingField) {
      return NextResponse.json(
        { message: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    if (!body.name || !String(body.name).trim()) {
      return NextResponse.json(
        { message: "Nama lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const price = Number(body.price);
    const durationMinutes = Number(body.durationMinutes);

    if (!Number.isSafeInteger(price) || price <= 0) {
      return NextResponse.json(
        { message: "Harga lapangan tidak valid." },
        { status: 400 }
      );
    }

    if (
      !Number.isInteger(durationMinutes) ||
      durationMinutes <= 0 ||
      durationMinutes > 1440
    ) {
      return NextResponse.json(
        { message: "Durasi lapangan tidak valid." },
        { status: 400 }
      );
    }

    const facilities = Array.isArray(body.facilities)
      ? body.facilities.map((item: unknown) => String(item).trim()).filter(Boolean).join(", ")
      : typeof body.facilities === "string"
        ? body.facilities.trim()
        : "";

    const updatedField = await prisma.field.update({
      where: { id },
      data: {
        name: String(body.name).trim(),
        location: body.location ? String(body.location).trim() : null,
        price,
        image: body.image ? String(body.image).trim() : null,
        type: body.type ? String(body.type).trim() : null,
        description: body.description
          ? String(body.description).trim()
          : null,
        facilities: facilities || null,
        durationMinutes,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Lapangan berhasil diperbarui.",
      field: formatField(updatedField),
    });
  } catch (error) {
    console.error("UPDATE FIELD ERROR:", error);

    return NextResponse.json(
      { message: "Gagal memperbarui lapangan." },
      { status: 500 }
    );
  }
}

// DELETE: Hapus lapangan
export async function DELETE(
  req: Request,
  context: Context
) {
  try {
    const { id } = await context.params;

    if (!id) {
      return NextResponse.json(
        { message: "ID lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const field = await prisma.field.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            bookings: true,
          },
        },
      },
    });

    if (!field) {
      return NextResponse.json(
        { message: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    // Lindungi riwayat booking agar tidak rusak
    if (field._count.bookings > 0) {
      return NextResponse.json(
        {
          message:
            "Lapangan tidak dapat dihapus karena sudah memiliki riwayat booking.",
        },
        { status: 400 }
      );
    }

    await prisma.field.delete({
      where: { id },
    });

    return NextResponse.json({
      success: true,
      message: "Lapangan berhasil dihapus.",
    });
  } catch (error) {
    console.error("DELETE FIELD ERROR:", error);

    return NextResponse.json(
      { message: "Gagal menghapus lapangan." },
      { status: 500 }
    );
  }
}
