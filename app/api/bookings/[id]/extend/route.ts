
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

export const runtime = "nodejs";

const EXTENSION_MINUTES = 60;
const HOLD_MINUTES = 15;

function addMinutesToTime(
  time: string,
  minutes: number
): string | null {
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
    return null;
  }

  const [hour, minute] = time.split(":").map(Number);
  const total = hour * 60 + minute + minutes;

  // Untuk tahap ini, perpanjangan tidak boleh melewati tengah malam.
  if (total >= 24 * 60) {
    return null;
  }

  const newHour = Math.floor(total / 60);
  const newMinute = total % 60;

  return `${String(newHour).padStart(2, "0")}:${String(
    newMinute
  ).padStart(2, "0")}`;
}

// =========================================================
// POST: Ajukan perpanjangan booking selama 60 menit
// POST /api/bookings/[id]/extend
// =========================================================
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Validasi login.
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }

    const { id } = await params;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { error: "ID booking tidak valid." },
        { status: 400 }
      );
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + HOLD_MINUTES * 60 * 1000
    );

    // 2. Proses pengecekan dan pembuatan permintaan
    // dalam transaksi database.
    const result = await prisma.$transaction(
      async (tx) => {
        // Bersihkan permintaan yang sudah kedaluwarsa.
        await tx.bookingExtension.updateMany({
          where: {
            status: "PENDING_PAYMENT",
            expiresAt: {
              lte: now,
            },
          },
          data: {
            status: "EXPIRED",
          },
        });

        // Booking harus milik pengguna yang login.
        const booking = await tx.booking.findFirst({
          where: {
            id,
            userId: session.user.id,
          },
          include: {
            field: {
              select: {
                id: true,
                name: true,
                price: true,
              },
            },
          },
        });

        if (!booking) {
          throw new Error("BOOKING_NOT_FOUND");
        }

        // Hanya booking yang sudah disetujui atau lunas
        // yang dapat diperpanjang.
        if (!["APPROVED", "PAID"].includes(booking.status)) {
          throw new Error("BOOKING_NOT_ELIGIBLE");
        }

        // Booking yang sudah dibatalkan atau ditolak
        // tidak boleh diperpanjang.
        if (
          ["CANCELED", "REJECTED"].includes(booking.status)
        ) {
          throw new Error("BOOKING_CANCELED");
        }

        // 3. Cegah permintaan perpanjangan ganda.
        const existingExtension =
          await tx.bookingExtension.findFirst({
            where: {
              bookingId: booking.id,
              status: "PENDING_PAYMENT",
              expiresAt: {
                gt: now,
              },
            },
          });

        if (existingExtension) {
          return {
            existing: true,
            extension: existingExtension,
            booking,
          };
        }

        // 4. Hitung waktu tambahan 60 menit.
        const oldTimeEnd = booking.timeEnd;

        const newTimeEnd = addMinutesToTime(
          oldTimeEnd,
          EXTENSION_MINUTES
        );

        if (!newTimeEnd) {
          throw new Error("EXTENSION_CROSSES_MIDNIGHT");
        }

        // 5. Harga perpanjangan menggunakan harga normal
        // satu jam dari database, tanpa diskon member.
        const additionalAmount = booking.field.price;

        if (
          !Number.isSafeInteger(additionalAmount) ||
          additionalAmount <= 0
        ) {
          throw new Error("INVALID_FIELD_PRICE");
        }

        // 6. Periksa bentrok dengan booking lain.
        const bookingConflict = await tx.booking.findFirst({
          where: {
            id: {
              not: booking.id,
            },
            fieldId: booking.fieldId,
            date: booking.date,
            status: {
              notIn: ["REJECTED", "CANCELED"],
            },
            timeStart: {
              lt: newTimeEnd,
            },
            timeEnd: {
              gt: oldTimeEnd,
            },
          },
          select: {
            id: true,
            timeStart: true,
            timeEnd: true,
          },
        });

        if (bookingConflict) {
          throw new Error("EXTENSION_TIME_CONFLICT");
        }

        // 7. Periksa slot yang sedang ditahan oleh
        // permintaan perpanjangan pengguna lain.
        const extensionConflict =
          await tx.bookingExtension.findFirst({
            where: {
              status: "PENDING_PAYMENT",
              expiresAt: {
                gt: now,
              },
              oldTimeEnd: {
                lt: newTimeEnd,
              },
              newTimeEnd: {
                gt: oldTimeEnd,
              },
              booking: {
                is: {
                  fieldId: booking.fieldId,
                  date: booking.date,
                  status: {
                    notIn: ["REJECTED", "CANCELED"],
                  },
                },
              },
            },
            select: {
              id: true,
            },
          });

        if (extensionConflict) {
          throw new Error("EXTENSION_TIME_CONFLICT");
        }

        // 8. Simpan permintaan perpanjangan.
        // Belum mengubah Booking.timeEnd.
        const extension = await tx.bookingExtension.create({
          data: {
            bookingId: booking.id,
            oldTimeEnd,
            newTimeEnd,
            additionalMinutes: EXTENSION_MINUTES,
            additionalAmount,
            status: "PENDING_PAYMENT",
            paymentStatus: "UNPAID",
            expiresAt,
          },
        });

        return {
          existing: false,
          extension,
          booking,
        };
      },
      {
        isolationLevel:
          Prisma.TransactionIsolationLevel.Serializable,
      }
    );

    // 9. Respons jika sudah ada permintaan aktif.
    if (result.existing) {
      return NextResponse.json(
        {
          success: true,
          message:
            "Masih ada permintaan perpanjangan yang menunggu pembayaran.",
          extension: result.extension,
          booking: {
            id: result.booking.id,
            timeEnd: result.booking.timeEnd,
          },
        },
        { status: 200 }
      );
    }

    // 10. Respons permintaan baru.
    return NextResponse.json(
      {
        success: true,
        message:
          "Permintaan perpanjangan berhasil dibuat. Silakan lanjutkan pembayaran.",
        extension: result.extension,
        booking: {
          id: result.booking.id,
          fieldName: result.booking.field.name,
          timeStart: result.booking.timeStart,
          timeEnd: result.booking.timeEnd,
        },
        payment: {
          amount: result.extension.additionalAmount,
          durationMinutes:
            result.extension.additionalMinutes,
          expiresAt: result.extension.expiresAt,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error) {
      const errors: Record<
        string,
        { message: string; status: number }
      > = {
        BOOKING_NOT_FOUND: {
          message: "Booking tidak ditemukan atau bukan milikmu.",
          status: 404,
        },
        BOOKING_NOT_ELIGIBLE: {
          message:
            "Booking harus sudah disetujui sebelum dapat diperpanjang.",
          status: 400,
        },
        BOOKING_CANCELED: {
          message:
            "Booking yang dibatalkan atau ditolak tidak dapat diperpanjang.",
          status: 400,
        },
        EXTENSION_CROSSES_MIDNIGHT: {
          message:
            "Perpanjangan 60 menit tidak dapat melewati tengah malam.",
          status: 400,
        },
        INVALID_FIELD_PRICE: {
          message: "Harga lapangan tidak valid.",
          status: 400,
        },
        EXTENSION_TIME_CONFLICT: {
          message:
            "Waktu tambahan sudah digunakan atau sedang ditahan booking lain.",
          status: 409,
        },
      };

      const knownError = errors[error.message];

      if (knownError) {
        return NextResponse.json(
          { error: knownError.message },
          { status: knownError.status }
        );
      }
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      return NextResponse.json(
        {
          error:
            "Jadwal sedang diproses pengguna lain. Silakan coba kembali.",
        },
        { status: 409 }
      );
    }

    console.error(
      "POST /api/bookings/[id]/extend error:",
      error
    );

    return NextResponse.json(
      { error: "Gagal mengajukan perpanjangan booking." },
      { status: 500 }
    );
  }
}
