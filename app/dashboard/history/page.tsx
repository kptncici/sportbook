
"use client";

import { useCallback, useEffect, useState } from "react";

type PaymentType = "DP" | "FULL";

type Booking = {
  id: string;
  date: string;
  timeStart: string;
  timeEnd: string;
  status: string;
  checkedIn?: boolean;
  createdAt: string;
  originalPrice?: number | null;
  discountAmount?: number | null;
  totalAmount?: number | null;
  dpAmount?: number | null;
  paidAmount?: number;
  paymentStatus?: string;
  field?: {
    name?: string;
    price?: number;
  };
};

type SnapResponse = {
  success?: boolean;
  token?: string;
  paymentUrl?: string | null;
  orderId?: string;
  paymentType?: PaymentType;
  amount?: number;
  paidAmount?: number;
  remainingAmount?: number;
  error?: string;
};

type ExtensionResponse = {
  success?: boolean;
  token?: string;
  paymentUrl?: string | null;
  extensionId?: string;
  id?: string;
  extension?: {
    id?: string;
  };
  error?: string;
};

const formatRupiah = (num?: number | null) => {
  if (typeof num !== "number" || !Number.isFinite(num)) {
    return "Rp 0";
  }

  return `Rp ${num.toLocaleString("id-ID")}`;
};

function getTotalAmount(booking: Booking): number {
  return (
    booking.totalAmount ??
    Math.max(
      0,
      (booking.originalPrice ?? booking.field?.price ?? 0) -
        (booking.discountAmount ?? 0)
    )
  );
}

function getRemaining(booking: Booking): number {
  return Math.max(
    0,
    getTotalAmount(booking) - (booking.paidAmount ?? 0)
  );
}

function isBookingPaid(booking: Booking): boolean {
  return (
    ["PAID", "FULLY_PAID"].includes(
      booking.paymentStatus ?? ""
    ) || booking.status === "PAID"
  );
}

function hasPartialPayment(booking: Booking): boolean {
  return (
    (booking.paidAmount ?? 0) > 0 ||
    booking.paymentStatus === "DP_PAID"
  );
}

function isPaymentPending(booking: Booking): boolean {
  return ["DP_PENDING", "FULL_PENDING"].includes(
    booking.paymentStatus ?? ""
  );
}

function getPendingPaymentType(
  booking: Booking
): PaymentType | null {
  if (booking.paymentStatus === "DP_PENDING") return "DP";
  if (booking.paymentStatus === "FULL_PENDING") return "FULL";

  return null;
}

function getPaymentLabel(booking: Booking): string {
  if (isBookingPaid(booking)) return "LUNAS";

  if (booking.paymentStatus === "DP_PENDING") {
    return "MENUNGGU PEMBAYARAN DP";
  }

  if (booking.paymentStatus === "FULL_PENDING") {
    return "MENUNGGU PEMBAYARAN PENUH";
  }

  if (hasPartialPayment(booking)) {
    return "DP SUDAH DIBAYAR";
  }

  return "BELUM MEMBAYAR";
}

export default function UserHistoryPage() {
  const [rows, setRows] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [payingId, setPayingId] = useState<string | null>(null);

  // =====================================================
  // MEMUAT RIWAYAT BOOKING
  // =====================================================
  const load = useCallback(async (silent = false) => {
    try {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const res = await fetch("/api/bookings/history", {
        method: "GET",
        cache: "no-store",
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data?.error || "Gagal memuat riwayat booking."
        );
      }

      setRows(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Gagal memuat riwayat booking:", error);

      if (!silent) {
        alert(
          error instanceof Error
            ? error.message
            : "Gagal memuat riwayat booking."
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // =====================================================
  // MEMUAT MIDTRANS SNAP.JS
  // =====================================================
  const ensureSnapLoaded = useCallback(async () => {
    if (window.snap) return;

    const clientKey =
      process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY;

    if (!clientKey) {
      throw new Error(
        "Midtrans Client Key belum dikonfigurasi."
      );
    }

    const scriptUrl =
      "https://app.sandbox.midtrans.com/snap/snap.js";

    const existingScript = document.querySelector(
      `script[src="${scriptUrl}"]`
    ) as HTMLScriptElement | null;

    if (existingScript) {
      await new Promise<void>((resolve, reject) => {
        if (window.snap) {
          resolve();
          return;
        }

        const onLoad = () => {
          cleanup();
          window.snap
            ? resolve()
            : reject(
                new Error("Midtrans Snap belum siap.")
              );
        };

        const onError = () => {
          cleanup();
          reject(
            new Error("Gagal memuat Midtrans Snap.")
          );
        };

        const cleanup = () => {
          existingScript.removeEventListener("load", onLoad);
          existingScript.removeEventListener("error", onError);
        };

        existingScript.addEventListener("load", onLoad);
        existingScript.addEventListener("error", onError);
      });

      return;
    }

    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");

      script.src = scriptUrl;
      script.setAttribute("data-client-key", clientKey);
      script.async = true;

      script.onload = () => {
        if (window.snap) {
          resolve();
        } else {
          reject(
            new Error("Midtrans Snap belum siap.")
          );
        }
      };

      script.onerror = () => {
        reject(
          new Error("Gagal memuat Midtrans Snap.")
        );
      };

      document.body.appendChild(script);
    });
  }, []);

  // =====================================================
  // PEMBAYARAN DP ATAU PELUNASAN
  // =====================================================
  async function handlePayment(
    booking: Booking,
    paymentType: PaymentType
  ) {
    if (payingId) return;

    if (["CANCELED", "REJECTED"].includes(booking.status)) {
      alert("Booking dibatalkan atau ditolak dan tidak dapat dibayar.");
      return;
    }

    if (booking.status !== "APPROVED") {
      alert("Booking harus disetujui admin sebelum pembayaran.");
      return;
    }

    if (isBookingPaid(booking)) {
      alert("Booking ini sudah lunas.");
      await load(true);
      return;
    }

    if (
      paymentType === "DP" &&
      hasPartialPayment(booking)
    ) {
      alert("DP sudah dibayar. Silakan pilih Lunasi.");
      return;
    }

    try {
      setPayingId(booking.id);

      const res = await fetch("/api/payment/snap", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingId: booking.id,
          paymentType,
        }),
      });

      const data: SnapResponse = await res.json();

      if (!res.ok) {
        await load(true);

        throw new Error(
          data.error || "Gagal membuat transaksi pembayaran."
        );
      }

      if (!data.token) {
        throw new Error(
          "Token pembayaran Midtrans tidak ditemukan."
        );
      }

      if (data.paymentType !== paymentType) {
        throw new Error(
          "Jenis pembayaran dari server tidak sesuai."
        );
      }

      if (
        typeof data.amount !== "number" ||
        !Number.isSafeInteger(data.amount) ||
        data.amount <= 0
      ) {
        throw new Error("Nominal pembayaran tidak valid.");
      }

      await ensureSnapLoaded();

      if (!window.snap) {
        throw new Error("Midtrans Snap belum tersedia.");
      }

      window.snap.pay(data.token, {
        onSuccess: () => {
          setPayingId(null);

          alert(
            "Pembayaran berhasil diterima Midtrans. Riwayat akan diperbarui setelah notifikasi pembayaran diproses."
          );

          void load(true);
        },

        onPending: () => {
          setPayingId(null);

          alert(
            "Pembayaran masih menunggu konfirmasi Midtrans. Selesaikan pembayaran sesuai instruksi."
          );

          void load(true);
        },

        onError: () => {
          setPayingId(null);

          alert(
            "Pembayaran gagal. Silakan periksa status transaksi dan coba kembali."
          );

          void load(true);
        },

        onClose: () => {
          setPayingId(null);
          void load(true);
        },
      });
    } catch (error) {
      console.error("Payment Error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal memproses pembayaran."
      );

      setPayingId(null);
      await load(true);
    }
  }

  // =====================================================
  // PERPANJANGAN BOOKING 60 MENIT
  // =====================================================
  async function handleExtension(booking: Booking) {
    if (payingId) return;

    if (
      !["APPROVED", "PAID"].includes(booking.status)
    ) {
      alert(
        "Perpanjangan hanya dapat diajukan pada booking yang sudah disetujui atau lunas."
      );
      return;
    }

    const confirmed = window.confirm(
      `Ajukan perpanjangan booking lapangan ${booking.field?.name ?? ""} selama 60 menit?\n\nBiaya perpanjangan menggunakan harga normal lapangan, tanpa diskon member.\n\nKamu akan diarahkan ke pembayaran Midtrans.`
    );

    if (!confirmed) return;

    try {
      setPayingId(booking.id);

      // Tahap 1: Ajukan perpanjangan dan periksa ketersediaan.
      const extensionRes = await fetch(
        `/api/bookings/${booking.id}/extend`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const extensionData: ExtensionResponse =
        await extensionRes.json();

      if (!extensionRes.ok) {
        throw new Error(
          extensionData.error ||
            "Gagal mengajukan perpanjangan booking."
        );
      }

      const extensionId =
        extensionData.extension?.id ??
        extensionData.extensionId ??
        extensionData.id;

      if (!extensionId) {
        throw new Error(
          "ID perpanjangan tidak ditemukan dari server."
        );
      }

      // Tahap 2: Buat transaksi Midtrans khusus perpanjangan.
      const paymentRes = await fetch(
        "/api/payment/extension",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            extensionId,
          }),
        }
      );

      const paymentData: ExtensionResponse =
        await paymentRes.json();

      if (!paymentRes.ok) {
        throw new Error(
          paymentData.error ||
            "Gagal membuat pembayaran perpanjangan."
        );
      }

      if (!paymentData.token) {
        throw new Error(
          "Token pembayaran perpanjangan tidak ditemukan."
        );
      }

      // Tahap 3: Buka Midtrans Snap.
      await ensureSnapLoaded();

      if (!window.snap) {
        throw new Error("Midtrans Snap belum tersedia.");
      }

      window.snap.pay(paymentData.token, {
        onSuccess: () => {
          setPayingId(null);

          alert(
            "Pembayaran perpanjangan berhasil diterima Midtrans. Waktu booking akan diperbarui setelah notifikasi pembayaran diproses."
          );

          void load(true);
        },

        onPending: () => {
          setPayingId(null);

          alert(
            "Pembayaran perpanjangan masih menunggu konfirmasi. Selesaikan pembayaran sesuai instruksi Midtrans. Slot tambahan ditahan maksimal 15 menit."
          );

          void load(true);
        },

        onError: () => {
          setPayingId(null);

          alert(
            "Pembayaran perpanjangan gagal. Periksa status transaksi sebelum mencoba kembali."
          );

          void load(true);
        },

        onClose: () => {
          setPayingId(null);

          alert(
            "Halaman pembayaran ditutup. Jika belum membayar, permintaan perpanjangan tetap menunggu hingga batas waktu 15 menit."
          );

          void load(true);
        },
      });
    } catch (error) {
      console.error("Extension Error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal memproses perpanjangan booking."
      );

      setPayingId(null);
      await load(true);
    }
  }

  // =====================================================
  // TOTAL KESELURUHAN
  // =====================================================
  const total = rows.reduce(
    (sum, booking) => sum + getTotalAmount(booking),
    0
  );

  // =====================================================
  // TAMPILAN
  // =====================================================
  return (
    <div className="min-h-screen p-6 text-white bg-gradient-to-b from-blue-900 to-blue-700">
      <div className="max-w-5xl mx-auto space-y-6">
        <h1 className="text-2xl font-bold">
          📅 Riwayat Booking Saya
        </h1>

        {/* TOMBOL AKSI HALAMAN */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() =>
              window.open(
                "/api/bookings/export/excel",
                "_blank"
              )
            }
            className="bg-emerald-600 hover:bg-emerald-700 px-3 py-2 rounded text-white"
          >
            📗 Export Excel
          </button>

          <button
            onClick={() => void load(true)}
            disabled={refreshing}
            className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 px-3 py-2 rounded text-white"
          >
            {refreshing
              ? "Memperbarui..."
              : "↻ Perbarui Status"}
          </button>
        </div>

        {/* TABEL RIWAYAT */}
        <div className="glass-card rounded-xl overflow-x-auto p-4">
          <table className="w-full text-sm text-white">
            <thead className="bg-white/10">
              <tr>
                <th className="p-2">Lapangan</th>
                <th className="p-2">Tanggal</th>
                <th className="p-2">Waktu</th>
                <th className="p-2">Status</th>
                <th className="p-2 text-center">Invoice</th>
                <th className="p-2 text-center">Aksi</th>
                <th className="p-2 text-right">Total</th>
              </tr>
            </thead>

            <tbody>
              {loading && (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-5 text-gray-300"
                  >
                    ⏳ Memuat data...
                  </td>
                </tr>
              )}

              {!loading && rows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-5 text-gray-300"
                  >
                    Belum ada booking.
                  </td>
                </tr>
              )}

              {!loading &&
                rows.map((booking) => {
                  const remaining = getRemaining(booking);
                  const paidAmount = booking.paidAmount ?? 0;

                  const paid = isBookingPaid(booking);
                  const partial = hasPartialPayment(booking);
                  const pending = isPaymentPending(booking);

                  const pendingType =
                    getPendingPaymentType(booking);

                  const canceled = [
                    "CANCELED",
                    "REJECTED",
                  ].includes(booking.status);

                  const approved =
                    booking.status === "APPROVED";

                  const canExtend =
                    approved || booking.status === "PAID";

                  const isPaying =
                    payingId === booking.id;

                  const canPay =
                    approved && !canceled && !paid;

                  const paymentLabel =
                    getPaymentLabel(booking);

                  return (
                    <tr
                      key={booking.id}
                      className="border-b border-white/10"
                    >
                      {/* LAPANGAN */}
                      <td className="p-2">
                        {booking.field?.name ?? "-"}
                      </td>

                      {/* TANGGAL */}
                      <td className="p-2">
                        {new Date(
                          booking.date
                        ).toLocaleDateString("id-ID")}
                      </td>

                      {/* WAKTU */}
                      <td className="p-2 whitespace-nowrap">
                        {booking.timeStart} - {booking.timeEnd}
                      </td>

                      {/* STATUS */}
                      <td className="p-2">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`px-2 py-1 rounded text-xs font-semibold ${
                              paid
                                ? "bg-blue-500 text-white"
                                : canceled
                                  ? "bg-gray-500 text-white"
                                  : approved
                                    ? "bg-green-500 text-black"
                                    : booking.status === "PENDING"
                                      ? "bg-yellow-400 text-black"
                                      : "bg-white/20 text-white"
                            }`}
                          >
                            {booking.status}
                          </span>

                          <span className="text-xs text-blue-100">
                            {paymentLabel}
                          </span>

                          {partial && !paid && (
                            <>
                              <span className="text-xs text-amber-200">
                                Sudah dibayar: {formatRupiah(paidAmount)}
                              </span>

                              {paidAmount > 0 && (
                                <span className="text-xs text-amber-200">
                                  Sisa: {formatRupiah(remaining)}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </td>

                      {/* INVOICE */}
                      <td className="p-2 text-center">
                        {(approved || paid) ? (
                          <a
                            href={`/api/bookings/${booking.id}/invoice`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-300 hover:text-blue-100"
                          >
                            Lihat
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>

                      {/* AKSI PEMBAYARAN DAN PERPANJANGAN */}
                      <td className="p-2 text-center">
                        <div className="flex flex-col items-center gap-2">
                          {/* SUDAH LUNAS */}
                          {paid && (
                            <span className="text-xs font-semibold text-green-300">
                              ✓ Lunas
                            </span>
                          )}

                          {/* BOOKING DIBATALKAN */}
                          {!paid && canceled && (
                            <span className="text-xs text-gray-300">
                              Tidak dapat dibayar
                            </span>
                          )}

                          {/* MENUNGGU PERSETUJUAN ADMIN */}
                          {!paid &&
                            !canceled &&
                            booking.status === "PENDING" && (
                              <span className="rounded bg-yellow-400 px-3 py-2 text-xs font-semibold text-black inline-block">
                                Menunggu persetujuan admin
                              </span>
                            )}

                          {/* PEMBAYARAN BOOKING UTAMA */}
                          {canPay && (
                            <div className="flex flex-col items-center gap-2">
                              {pending && pendingType && (
                                <>
                                  <span className="rounded bg-yellow-400 px-3 py-2 text-xs font-semibold text-black">
                                    {pendingType === "DP"
                                      ? "Menunggu pembayaran DP"
                                      : "Menunggu pembayaran pelunasan"}
                                  </span>

                                  <button
                                    onClick={() =>
                                      void handlePayment(
                                        booking,
                                        pendingType
                                      )
                                    }
                                    disabled={payingId !== null}
                                    className="whitespace-nowrap rounded bg-blue-500 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
                                  >
                                    {isPaying
                                      ? "Memeriksa..."
                                      : "Lanjutkan / Periksa Pembayaran"}
                                  </button>
                                </>
                              )}

                              {!pending && (
                                <>
                                  {!partial && (
                                    <button
                                      onClick={() =>
                                        void handlePayment(
                                          booking,
                                          "DP"
                                        )
                                      }
                                      disabled={payingId !== null}
                                      className="whitespace-nowrap rounded bg-amber-500 px-3 py-2 text-xs font-semibold text-black hover:bg-amber-600 disabled:opacity-50"
                                    >
                                      {isPaying
                                        ? "Memproses..."
                                        : `Bayar DP ${formatRupiah(
                                            booking.dpAmount ??
                                              Math.round(
                                                getTotalAmount(booking) * 0.3
                                              )
                                          )}`}
                                    </button>
                                  )}

                                  <button
                                    onClick={() =>
                                      void handlePayment(
                                        booking,
                                        "FULL"
                                      )
                                    }
                                    disabled={
                                      payingId !== null ||
                                      remaining <= 0
                                    }
                                    className="whitespace-nowrap rounded bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                                  >
                                    {isPaying
                                      ? "Memproses..."
                                      : partial
                                        ? "Lunasi Sisa Tagihan"
                                        : `Bayar Penuh ${formatRupiah(
                                            remaining
                                          )}`}
                                  </button>
                                </>
                              )}
                            </div>
                          )}

                          {/* TOMBOL PERPANJANGAN */}
                          {canExtend && (
                            <div className="mt-2 border-t border-white/20 pt-2 w-full">
                              <button
                                onClick={() =>
                                  void handleExtension(booking)
                                }
                                disabled={payingId !== null}
                                className="whitespace-nowrap rounded bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50 w-full"
                              >
                                {isPaying
                                  ? "Memproses..."
                                  : "＋ Perpanjang 60 Menit"}
                              </button>

                              <p className="mt-1 text-[10px] text-blue-100">
                                Biaya normal lapangan, tanpa diskon member
                              </p>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* TOTAL */}
                      <td className="p-2 text-right whitespace-nowrap">
                        {formatRupiah(getTotalAmount(booking))}
                      </td>
                    </tr>
                  );
                })}
            </tbody>

            {/* TOTAL KESELURUHAN */}
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-white/10 font-semibold">
                  <td
                    colSpan={6}
                    className="p-2 text-right"
                  >
                    Total
                  </td>

                  <td className="p-2 text-right">
                    {formatRupiah(total)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
