
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const fields = await prisma.field.findMany({
      select: {
        id: true,
        name: true,
        location: true,
        price: true,
        image: true,
      },
      orderBy: {
        name: "asc",
      },
    });

    return NextResponse.json(fields, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Gagal mengambil daftar lapangan:", error);

    return NextResponse.json(
      { error: "Gagal mengambil daftar lapangan." },
      { status: 500 }
    );
  }
}
