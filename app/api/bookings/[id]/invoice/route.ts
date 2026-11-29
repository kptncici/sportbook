
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import QRCode from "qrcode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = {
  params: Promise<{ id: string }>;
};

// ==========================================
// FORMAT RUPIAH
// ==========================================
function rupiah(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

// ==========================================
// ESCAPE HTML
// ==========================================
function escapeHtml(value: unknown) {
  return String(value ?? "-").replace(
    /[&<>"']/g,
    (character) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      };

      return entities[character];
    }
  );
}

// ==========================================
// LABEL STATUS PEMBAYARAN
// ==========================================
function getPaymentLabel(status: string) {
  const labels: Record<string, string> = {
    UNPAID: "Belum Membayar",
    DP_PENDING: "Menunggu Pembayaran DP",
    DP_PAID: "DP Sudah Dibayar",
    FULL_PENDING: "Menunggu Pelunasan",
    PAID: "Lunas",
    FULLY_PAID: "Lunas",
  };

  return labels[status] ?? status;
}

// ==========================================
// LABEL STATUS BOOKING
// ==========================================
function getBookingLabel(status: string) {
  const labels: Record<string, string> = {
    PENDING: "Menunggu Persetujuan",
    APPROVED: "Disetujui",
    REJECTED: "Ditolak",
    CANCELED: "Dibatalkan",
    PAID: "Lunas",
  };

  return labels[status] ?? status;
}

// ==========================================
// GENERATE E-TICKET
// ==========================================
export async function GET(
  req: Request,
  context: Context
) {
  try {
    // ==========================================
    // 1. AUTENTIKASI PENGGUNA
    // ==========================================
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return new NextResponse("Silakan login terlebih dahulu.", {
        status: 401,
      });
    }

    const { id } = await context.params;

    if (!id) {
      return new NextResponse("ID booking wajib diisi.", {
        status: 400,
      });
    }

    // ==========================================
    // 2. AMBIL DATA BOOKING
    // ==========================================
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        user: true,
        field: true,
      },
    });

    if (!booking) {
      return new NextResponse("Booking tidak ditemukan.", {
        status: 404,
      });
    }

    // ==========================================
    // 3. PEMERIKSAAN HAK AKSES
    // ==========================================
    const sessionUser = session.user as {
      id?: string;
      role?: string;
      email?: string | null;
    };

    const isAdmin = sessionUser.role === "ADMIN";

    const isOwner =
      sessionUser.id === booking.userId ||
      (
        !!sessionUser.email &&
        sessionUser.email === booking.user.email
      );

    if (!isAdmin && !isOwner) {
      return new NextResponse(
        "Kamu tidak memiliki akses ke invoice ini.",
        { status: 403 }
      );
    }

    // ==========================================
    // 4. HITUNG PEMBAYARAN
    // ==========================================
    const totalAmount =
      booking.totalAmount ??
      Math.max(
        0,
        (booking.originalPrice ?? booking.field.price) -
          (booking.discountAmount ?? 0)
      );

    const paidAmount = booking.paidAmount ?? 0;

    const remainingAmount = Math.max(
      0,
      totalAmount - paidAmount
    );

    const paymentStatus = booking.paymentStatus ?? "UNPAID";

    // ==========================================
    // 5. KODE BOOKING
    // ==========================================
    const bookingCode = `SB-${booking.id
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(-10)
      .toUpperCase()}`;

    // ==========================================
    // 6. GENERATE QR CODE
    // QR berisi ID BOOKING ASLI
    // agar cocok dengan API scanner admin.
    // ==========================================
    const qrCodeDataUrl = await QRCode.toDataURL(
      booking.id,
      {
        errorCorrectionLevel: "H",
        type: "image/png",
        width: 280,
        margin: 2,
        color: {
          dark: "#000000",
          light: "#FFFFFF",
        },
      }
    );

    // ==========================================
    // 7. FORMAT TANGGAL
    // ==========================================
    const bookingDate = new Intl.DateTimeFormat("id-ID", {
      dateStyle: "full",
      timeZone: "Asia/Jayapura",
    }).format(booking.date);

    const createdDate = new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Jayapura",
    }).format(booking.createdAt);

    // ==========================================
    // 8. STATUS BADGE
    // ==========================================
    const statusClass =
      booking.status === "APPROVED" ||
      booking.status === "PAID"
        ? "success"
        : booking.status === "REJECTED" ||
            booking.status === "CANCELED"
          ? "danger"
          : "pending";

    const paymentClass =
      remainingAmount <= 0
        ? "success"
        : paidAmount > 0
          ? "partial"
          : "pending";

    // ==========================================
    // 9. TEMPLATE E-TICKET
    // ==========================================
    const html = `
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">

  <title>SportBook - ${escapeHtml(bookingCode)}</title>

  <style>
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 35px 15px;
      background: #f1f5f9;
      color: #1e293b;
      font-family: Arial, sans-serif;
    }

    .ticket {
      max-width: 720px;
      margin: auto;
      background: white;
      border-radius: 18px;
      overflow: hidden;
      box-shadow: 0 10px 35px rgba(0,0,0,.08);
    }

    .header {
      background: linear-gradient(135deg, #1e3a8a, #2563eb);
      color: white;
      padding: 30px;
    }

    .brand {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: 1px;
    }

    .subtitle {
      margin-top: 7px;
      color: #dbeafe;
      font-size: 13px;
    }

    .code-area {
      padding: 25px 30px;
      background: #eff6ff;
      border-bottom: 1px dashed #93c5fd;
      text-align: center;
    }

    .code-label {
      color: #64748b;
      font-size: 12px;
      font-weight: bold;
      letter-spacing: 1px;
    }

    .code {
      margin-top: 8px;
      color: #1e3a8a;
      font-size: 29px;
      font-weight: 800;
      letter-spacing: 2px;
      overflow-wrap: anywhere;
    }

    .code-description {
      margin-top: 8px;
      font-size: 12px;
      color: #64748b;
    }

    /* QR CODE */
    .qr-container {
      margin: 25px auto 0;
      padding: 20px;
      max-width: 300px;
      background: white;
      border: 1px dashed #93c5fd;
      border-radius: 14px;
      text-align: center;
    }

    .qr-image {
      display: block;
      width: 210px;
      height: 210px;
      object-fit: contain;
      margin: 0 auto;
    }

    .qr-caption {
      margin-top: 12px;
      color: #1e3a8a;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 1px;
    }

    .qr-description {
      margin-top: 6px;
      color: #64748b;
      font-size: 12px;
      line-height: 1.5;
    }

    .content {
      padding: 25px 30px;
    }

    .section-title {
      font-size: 15px;
      font-weight: bold;
      color: #1e3a8a;
      margin: 5px 0 15px;
    }

    .row {
      display: flex;
      justify-content: space-between;
      gap: 15px;
      padding: 11px 0;
      border-bottom: 1px solid #e2e8f0;
      font-size: 14px;
    }

    .row span:first-child {
      color: #64748b;
    }

    .row strong {
      text-align: right;
      overflow-wrap: anywhere;
    }

    .status {
      display: inline-block;
      padding: 6px 11px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: bold;
    }

    .success {
      color: #166534;
      background: #dcfce7;
    }

    .pending {
      color: #92400e;
      background: #fef3c7;
    }

    .danger {
      color: #991b1b;
      background: #fee2e2;
    }

    .partial {
      color: #1d4ed8;
      background: #dbeafe;
    }

    .payment-box {
      background: #f8fafc;
      border-radius: 12px;
      padding: 18px;
      margin-top: 20px;
    }

    .footer {
      padding: 20px 30px;
      background: #f8fafc;
      color: #64748b;
      font-size: 12px;
      line-height: 1.6;
      text-align: center;
    }

    .actions {
      max-width: 720px;
      margin: 20px auto;
      display: flex;
      justify-content: center;
      gap: 10px;
    }

    button {
      padding: 12px 20px;
      border: none;
      border-radius: 8px;
      background: #2563eb;
      color: white;
      font-weight: bold;
      cursor: pointer;
    }

    button.secondary {
      background: #64748b;
    }

    @media(max-width: 480px) {
      body {
        padding: 12px;
      }

      .header,
      .content,
      .code-area {
        padding: 20px;
      }

      .row {
        font-size: 12px;
      }

      .code {
        font-size: 23px;
      }

      .qr-image {
        width: 190px;
        height: 190px;
      }
    }

    @media print {
      body {
        padding: 0;
        background: white;
      }

      .ticket {
        box-shadow: none;
        border: 1px solid #ddd;
      }

      .actions {
        display: none;
      }

      .header,
      .code-area {
        print-color-adjust: exact;
        -webkit-print-color-adjust: exact;
      }

      .qr-container {
        break-inside: avoid;
      }
    }
  </style>
</head>

<body>

  <main class="ticket">

    <header class="header">
      <div class="brand">SPORTBOOK</div>
      <div class="subtitle">BUKTI PEMESANAN LAPANGAN</div>
    </header>

    <section class="code-area">

      <div class="code-label">KODE BOOKING</div>

      <div class="code">
        ${escapeHtml(bookingCode)}
      </div>

      <div class="code-description">
        Simpan kode booking dan QR Code ini.
      </div>

      <!-- QR CODE BOOKING -->
      <div class="qr-container">

        <img
          src="${qrCodeDataUrl}"
          alt="QR Code Booking SportBook"
          class="qr-image"
        />

        <div class="qr-caption">
          SCAN QR CODE SAAT CHECK-IN
        </div>

        <div class="qr-description">
          Tunjukkan QR Code ini kepada petugas SportBook
          untuk melakukan verifikasi pemesanan.
        </div>

      </div>

    </section>

    <section class="content">

      <div class="section-title">
        INFORMASI PELANGGAN
      </div>

      <div class="row">
        <span>Nama pelanggan</span>
        <strong>${escapeHtml(booking.user.name)}</strong>
      </div>

      <div class="row">
        <span>Email</span>
        <strong>${escapeHtml(booking.user.email)}</strong>
      </div>

      <div class="section-title" style="margin-top:25px">
        DETAIL PEMESANAN
      </div>

      <div class="row">
        <span>Nama lapangan</span>
        <strong>${escapeHtml(booking.field.name)}</strong>
      </div>

      <div class="row">
        <span>Jenis lapangan</span>
        <strong>${escapeHtml(booking.field.type ?? "-")}</strong>
      </div>

      <div class="row">
        <span>Tanggal sewa</span>
        <strong>${escapeHtml(bookingDate)}</strong>
      </div>

      <div class="row">
        <span>Jam sewa</span>
        <strong>
          ${escapeHtml(booking.timeStart)} -
          ${escapeHtml(booking.timeEnd)}
        </strong>
      </div>

      <div class="row">
        <span>Status booking</span>
        <strong>
          <span class="status ${statusClass}">
            ${escapeHtml(getBookingLabel(booking.status))}
          </span>
        </strong>
      </div>

      <div class="row">
        <span>Status check-in</span>
        <strong>
          <span class="status ${booking.checkedIn ? "success" : "pending"}">
            ${booking.checkedIn ? "Sudah Check-in" : "Belum Check-in"}
          </span>
        </strong>
      </div>

      <div class="section-title" style="margin-top:25px">
        INFORMASI PEMBAYARAN
      </div>

      <div class="payment-box">

        <div class="row">
          <span>Harga awal</span>
          <strong>
            ${rupiah(booking.originalPrice ?? totalAmount)}
          </strong>
        </div>

        <div class="row">
          <span>Diskon member</span>
          <strong>
            ${rupiah(booking.discountAmount ?? 0)}
          </strong>
        </div>

        <div class="row">
          <span>Total biaya</span>
          <strong>${rupiah(totalAmount)}</strong>
        </div>

        <div class="row">
          <span>Nominal DP</span>
          <strong>
            ${rupiah(
              booking.dpAmount ?? Math.round(totalAmount * 0.3)
            )}
          </strong>
        </div>

        <div class="row">
          <span>Sudah dibayar</span>
          <strong>${rupiah(paidAmount)}</strong>
        </div>

        <div class="row">
          <span>Sisa tagihan</span>
          <strong>${rupiah(remainingAmount)}</strong>
        </div>

        <div class="row" style="border-bottom:none">
          <span>Status pembayaran</span>
          <strong>
            <span class="status ${paymentClass}">
              ${escapeHtml(getPaymentLabel(paymentStatus))}
            </span>
          </strong>
        </div>

      </div>

      <div class="row" style="margin-top:15px">
        <span>Waktu pemesanan</span>
        <strong>${escapeHtml(createdDate)}</strong>
      </div>

    </section>

    <footer class="footer">
      <strong>SPORTBOOK</strong><br>
      Simpan bukti pemesanan ini dan tunjukkan QR Code kepada petugas.<br>
      Bukti pemesanan ini bukan pengganti konfirmasi pembayaran dari Midtrans.
    </footer>

  </main>

  <div class="actions">
    <button onclick="window.print()">
      Cetak / Simpan PDF
    </button>

    <button class="secondary" onclick="window.close()">
      Tutup
    </button>
  </div>

</body>
</html>
`;

    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });

  } catch (error) {
    console.error("E-TICKET ERROR:", error);

    return NextResponse.json(
      {
        error: "Gagal membuat bukti pemesanan.",
      },
      { status: 500 }
    );
  }
}
