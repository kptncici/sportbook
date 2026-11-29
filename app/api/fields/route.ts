
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// =====================================================
// HELPER: Validasi dan normalisasi input
// =====================================================
function normalizeText(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const result = value.trim();

  return result.length > 0 ? result : null;
}

function normalizeFacilities(value: unknown): string | null {
  if (Array.isArray(value)) {
    const facilities = value
      .filter((item) => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);

    return facilities.length > 0
      ? facilities.join(", ")
      : null;
  }

  if (typeof value === "string") {
    const facilities = value
      .split(/[,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean);

    return facilities.length > 0
      ? facilities.join(", ")
      : null;
  }

  return null;
}

function validatePrice(value: unknown): number | null {
  const price =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;

  if (
    !Number.isSafeInteger(price) ||
    price <= 0
  ) {
    return null;
  }

  return price;
}

function validateDuration(value: unknown): number | null {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const duration = Number(value);

  if (
    !Number.isSafeInteger(duration) ||
    duration <= 0 ||
    duration > 1440
  ) {
    return null;
  }

  return duration;
}

// =====================================================
// GET: Mengambil seluruh data lapangan
// =====================================================
export async function GET() {
  try {
    const fields = await prisma.field.findMany({
      orderBy: {
        createdAt: "desc",
      },
    });

    const result = fields.map((field) => ({
      ...field,

      // Fasilitas dikirim sebagai array agar
      // mudah ditampilkan di halaman awal.
      facilities: field.facilities
        ? field.facilities
            .split(/[,;\n]/)
            .map((item) => item.trim())
            .filter(Boolean)
        : [],
    }));

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error("GET /api/fields error:", error);

    return NextResponse.json(
      {
        error: "Gagal mengambil data lapangan.",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// POST: Menambahkan lapangan baru
// =====================================================
export async function POST(req: Request) {
  try {
    const body = await req.json();

    const name = normalizeText(body.name);
    const location = normalizeText(body.location);
    const type = normalizeText(body.type);
    const description = normalizeText(body.description);
    const facilities = normalizeFacilities(body.facilities);

    const price = validatePrice(body.price);
    const durationMinutes = validateDuration(
      body.durationMinutes
    );

    // Validasi nama.
    if (!name) {
      return NextResponse.json(
        { error: "Nama lapangan wajib diisi." },
        { status: 400 }
      );
    }

    // Validasi harga.
    if (price === null) {
      return NextResponse.json(
        {
          error:
            "Harga lapangan harus berupa angka positif yang valid.",
        },
        { status: 400 }
      );
    }

    // Jika durasi diisi, harus valid.
    if (
      body.durationMinutes !== null &&
      body.durationMinutes !== undefined &&
      body.durationMinutes !== "" &&
      durationMinutes === null
    ) {
      return NextResponse.json(
        {
          error:
            "Durasi harus berupa angka antara 1 sampai 1440 menit.",
        },
        { status: 400 }
      );
    }

    // Gambar bersifat opsional.
    const image = normalizeText(body.image);

    // Buat data lapangan.
    const field = await prisma.field.create({
      data: {
        name,
        location,
        price,
        image,

        type,
        description,
        facilities,
        durationMinutes,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Lapangan berhasil ditambahkan.",
        field: {
          ...field,
          facilities: field.facilities
            ? field.facilities
                .split(/[,;\n]/)
                .map((item) => item.trim())
                .filter(Boolean)
            : [],
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/fields error:", error);

    // Nama lapangan harus unik.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: "Nama lapangan tersebut sudah digunakan.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        error: "Gagal menambahkan lapangan.",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// PUT: Memperbarui data lapangan
// =====================================================
export async function PUT(req: Request) {
  try {
    const body = await req.json();

    const id = normalizeText(body.id);

    if (!id) {
      return NextResponse.json(
        { error: "ID lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const existingField = await prisma.field.findUnique({
      where: { id },
    });

    if (!existingField) {
      return NextResponse.json(
        { error: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    const data: Prisma.FieldUpdateInput = {};

    if (body.name !== undefined) {
      const name = normalizeText(body.name);

      if (!name) {
        return NextResponse.json(
          { error: "Nama lapangan tidak boleh kosong." },
          { status: 400 }
        );
      }

      data.name = name;
    }

    if (body.location !== undefined) {
      data.location = normalizeText(body.location);
    }

    if (body.price !== undefined) {
      const price = validatePrice(body.price);

      if (price === null) {
        return NextResponse.json(
          { error: "Harga lapangan tidak valid." },
          { status: 400 }
        );
      }

      data.price = price;
    }

    if (body.image !== undefined) {
      data.image = normalizeText(body.image);
    }

    if (body.type !== undefined) {
      data.type = normalizeText(body.type);
    }

    if (body.description !== undefined) {
      data.description = normalizeText(body.description);
    }

    if (body.facilities !== undefined) {
      data.facilities = normalizeFacilities(
        body.facilities
      );
    }

    if (body.durationMinutes !== undefined) {
      const duration = validateDuration(
        body.durationMinutes
      );

      if (
        body.durationMinutes !== null &&
        body.durationMinutes !== "" &&
        duration === null
      ) {
        return NextResponse.json(
          { error: "Durasi penggunaan tidak valid." },
          { status: 400 }
        );
      }

      data.durationMinutes = duration;
    }

    const updatedField = await prisma.field.update({
      where: { id },
      data,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Data lapangan berhasil diperbarui.",
        field: {
          ...updatedField,
          facilities: updatedField.facilities
            ? updatedField.facilities
                .split(/[,;\n]/)
                .map((item) => item.trim())
                .filter(Boolean)
            : [],
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("PUT /api/fields error:", error);

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: "Nama lapangan tersebut sudah digunakan.",
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        error: "Gagal memperbarui data lapangan.",
      },
      { status: 500 }
    );
  }
}

// =====================================================
// DELETE: Menghapus lapangan
// =====================================================
export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "ID lapangan wajib diisi." },
        { status: 400 }
      );
    }

    const existingField = await prisma.field.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            bookings: true,
          },
        },
      },
    });

    if (!existingField) {
      return NextResponse.json(
        { error: "Lapangan tidak ditemukan." },
        { status: 404 }
      );
    }

    // Jangan hapus lapangan yang sudah memiliki riwayat booking.
    if (existingField._count.bookings > 0) {
      return NextResponse.json(
        {
          error:
            "Lapangan tidak dapat dihapus karena sudah memiliki riwayat booking. Silakan pertahankan data lapangan tersebut.",
        },
        { status: 409 }
      );
    }

    await prisma.field.delete({
      where: { id },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Lapangan berhasil dihapus.",
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("DELETE /api/fields error:", error);

    return NextResponse.json(
      {
        error: "Gagal menghapus lapangan.",
      },
      { status: 500 }
    );
  }
}
