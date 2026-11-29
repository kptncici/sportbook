import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET() {
  try {
    // Ambil sesi pengguna yang sedang login
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    // Periksa status member langsung dari database
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { isMember: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: "Pengguna tidak ditemukan." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { isMember: user.isMember },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Gagal mengambil status member:", error);

    return NextResponse.json(
      { error: "Gagal memeriksa status member." },
      { status: 500 }
    );
  }
}