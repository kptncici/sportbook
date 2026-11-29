
"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSession } from "next-auth/react";

type Field = {
  id: string;
  name: string;
  price: number;
};

type Availability = {
  start: string;
  end: string;
  label: string;
  status: string;
};

type MemberStatusResponse = {
  isMember: boolean;
};

type PaymentType = "DP" | "FULL";

type SnapResponse = {
  token: string;
  paymentUrl?: string;
  orderId: string;
  paymentType: PaymentType;
  amount: number;
  totalAmount?: number;
  dpAmount?: number;
  remainingAfterPayment?: number;
  error?: string;
};

type SnapCallbacks = {
  onSuccess: (result: unknown) => void;
  onPending: (result: unknown) => void;
  onError: (result: unknown) => void;
  onClose: () => void;
};

declare global {
  interface Window {
    snap?: {
      pay: (token: string, callbacks: SnapCallbacks) => void;
    };
  }
}

const formatRupiah = (amount: number) =>
  `Rp ${amount.toLocaleString("id-ID")}`;

function getLocalDate(date: Date) {
  const local = new Date(
    date.getTime() - date.getTimezoneOffset() * 60000
  );

  return local.toISOString().slice(0, 10);
}

export default function BookingPage() {
  const { status: sessionStatus } = useSession();

  const [date, setDate] = useState(() =>
    getLocalDate(new Date())
  );

  const [fields, setFields] = useState<Field[]>([]);
  const [fieldId, setFieldId] = useState("");
  const [slot, setSlot] = useState("");
  const [avail, setAvail] = useState<Availability[]>([]);

  const [loading, setLoading] = useState(false);
  const [snapReady, setSnapReady] = useState(false);

  const [isMember, setIsMember] = useState<boolean | null>(null);
  const [memberLoading, setMemberLoading] = useState(true);

  const [paymentType, setPaymentType] =
    useState<PaymentType>("DP");

  const selectedField = fields.find(
    (field) => field.id === fieldId
  );

  const originalPrice = selectedField?.price ?? 0;

  const discount =
    isMember === true
      ? Math.round(originalPrice * 0.1)
      : 0;

  const total = originalPrice - discount;

  const dpAmount = Math.round(total * 0.3);
  const remainingAfterDP = total - dpAmount;

  const paymentAmount =
    paymentType === "DP" ? dpAmount : total;

  // =====================================================
  // MIDTRANS SNAP SCRIPT
  // =====================================================
  useEffect(() => {
    const clientKey =
      process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY;

    if (!clientKey) {
      console.error(
        "NEXT_PUBLIC_MIDTRANS_CLIENT_KEY belum diatur."
      );
      return;
    }

    if (window.snap) {
      setSnapReady(true);
      return;
    }

    const existingScript = document.getElementById(
      "midtrans-snap-script"
    ) as HTMLScriptElement | null;

    if (existingScript) {
      const handleLoad = () => setSnapReady(true);
      existingScript.addEventListener("load", handleLoad);

      return () => {
        existingScript.removeEventListener("load", handleLoad);
      };
    }

    const script = document.createElement("script");

    script.id = "midtrans-snap-script";
    script.src =
      "https://app.sandbox.midtrans.com/snap/snap.js";
    script.setAttribute("data-client-key", clientKey);
    script.async = true;

    script.onload = () => {
      setSnapReady(true);
    };

    script.onerror = () => {
      setSnapReady(false);
      console.error("Gagal memuat Midtrans Snap.");
    };

    document.body.appendChild(script);

    return () => {
      script.onload = null;
      script.onerror = null;
    };
  }, []);

  // =====================================================
  // AMBIL DATA LAPANGAN
  // =====================================================
  useEffect(() => {
    let cancelled = false;

    async function loadFields() {
      try {
        const response = await fetch("/api/fields", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Gagal mengambil data lapangan.");
        }

        const data: Field[] = await response.json();

        if (!cancelled) {
          setFields(data);
        }
      } catch (error) {
        console.error("Gagal memuat lapangan:", error);
      }
    }

    void loadFields();

    return () => {
      cancelled = true;
    };
  }, []);

  // =====================================================
  // AMBIL STATUS MEMBER
  // =====================================================
  useEffect(() => {
    let cancelled = false;

    async function loadMemberStatus() {
      if (sessionStatus === "loading") return;

      if (sessionStatus !== "authenticated") {
        setIsMember(null);
        setMemberLoading(false);
        return;
      }

      setMemberLoading(true);

      try {
        const response = await fetch("/api/member/status", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error(
            `Gagal memeriksa status member (${response.status}).`
          );
        }

        const data: MemberStatusResponse =
          await response.json();

        if (typeof data.isMember !== "boolean") {
          throw new Error("Respons status member tidak valid.");
        }

        if (!cancelled) {
          setIsMember(data.isMember);
        }
      } catch (error) {
        console.error("Gagal memuat status member:", error);

        if (!cancelled) {
          setIsMember(null);
        }
      } finally {
        if (!cancelled) {
          setMemberLoading(false);
        }
      }
    }

    void loadMemberStatus();

    return () => {
      cancelled = true;
    };
  }, [sessionStatus]);

  // =====================================================
  // AMBIL JADWAL LAPANGAN
  // =====================================================
  useEffect(() => {
    let cancelled = false;

    setSlot("");
    setAvail([]);

    if (!fieldId || !date) return;

    async function loadAvailability() {
      try {
        const response = await fetch("/api/availability", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ date, fieldId }),
        });

        if (!response.ok) {
          throw new Error("Gagal mengambil jadwal lapangan.");
        }

        const data: Availability[] = await response.json();

        if (!cancelled) {
          setAvail(data);
        }
      } catch (error) {
        console.error("Gagal memuat jadwal:", error);
      }
    }

    void loadAvailability();

    return () => {
      cancelled = true;
    };
  }, [date, fieldId]);

  // =====================================================
  // PROSES BOOKING DAN PEMBAYARAN
  // =====================================================
  async function submit() {
    if (sessionStatus !== "authenticated") {
      alert("Silakan login terlebih dahulu.");
      return;
    }

    if (!fieldId || !slot || !date) {
      alert("Lengkapi tanggal, lapangan, dan jam booking.");
      return;
    }

    if (memberLoading || isMember === null) {
      alert("Status member belum dapat diverifikasi.");
      return;
    }

    if (!selectedField || total <= 0) {
      alert("Rincian harga booking tidak valid.");
      return;
    }

    if (!snapReady || !window.snap) {
      alert(
        "Midtrans belum siap. Periksa koneksi internet dan konfigurasi Client Key."
      );
      return;
    }

    const [timeStart, timeEnd] = slot.split("|");

    if (!timeStart || !timeEnd) {
      alert("Pilihan jam booking tidak valid.");
      return;
    }

    setLoading(true);

    try {
      // LANGKAH 1: BUAT BOOKING
      const bookingResponse = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fieldId,
          date,
          timeStart,
          timeEnd,
        }),
      });

      const bookingData = await bookingResponse.json();

      if (!bookingResponse.ok || !bookingData?.id) {
        throw new Error(
          bookingData?.error || "Gagal membuat booking."
        );
      }

      const bookingId = bookingData.id as string;

      // LANGKAH 2: BUAT TRANSAKSI DP ATAU FULL
      const paymentResponse = await fetch(
        "/api/payment/snap",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            bookingId,
            paymentType,
          }),
        }
      );

      const paymentData: SnapResponse =
        await paymentResponse.json();

      if (!paymentResponse.ok || !paymentData.token) {
        throw new Error(
          paymentData.error ||
            "Booking berhasil dibuat, tetapi transaksi pembayaran gagal dibuat. Silakan lanjutkan pembayaran melalui Riwayat Booking."
        );
      }

      // LANGKAH 3: VALIDASI NOMINAL DARI SERVER
      if (
        paymentData.amount !== paymentAmount ||
        paymentData.paymentType !== paymentType
      ) {
        console.error("Perbedaan rincian pembayaran:", {
          pilihanPelanggan: paymentType,
          nominalPelanggan: paymentAmount,
          pilihanServer: paymentData.paymentType,
          nominalServer: paymentData.amount,
        });

        throw new Error(
          "Nominal pembayaran dari server tidak sesuai. Booking sudah tersimpan. Silakan periksa Riwayat Booking sebelum mencoba lagi."
        );
      }

      // LANGKAH 4: BUKA QRIS / MIDTRANS SNAP
      window.snap.pay(paymentData.token, {
        onSuccess: () => {
          alert(
            paymentType === "DP"
              ? "Pembayaran DP berhasil! Sisa tagihan dapat dilunasi melalui Riwayat Booking."
              : "Pembayaran berhasil! Booking kamu sudah dibayar penuh."
          );

          window.location.href = "/dashboard/history";
        },

        onPending: () => {
          alert(
            "Transaksi berhasil dibuat dan menunggu pembayaran. Selesaikan pembayaran QRIS terlebih dahulu."
          );

          window.location.href = "/dashboard/history";
        },

        onError: () => {
          alert(
            "Pembayaran belum berhasil. Silakan periksa status transaksi melalui Riwayat Booking."
          );

          window.location.href = "/dashboard/history";
        },

        onClose: () => {
          alert(
            "Jendela pembayaran ditutup. Booking tetap tersimpan. Kamu dapat melanjutkan pembayaran melalui Riwayat Booking."
          );

          window.location.href = "/dashboard/history";
        },
      });
    } catch (error) {
      console.error("Booking/payment error:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat membuat booking atau pembayaran."
      );
    } finally {
      setLoading(false);
    }
  }

  const today = getLocalDate(new Date());

  const maxDate = (() => {
    const dateLimit = new Date();
    dateLimit.setDate(dateLimit.getDate() + 30);
    return getLocalDate(dateLimit);
  })();

  return (
    <div className="min-h-screen bg-gray-50 p-4 md:p-6">
      <h1 className="mb-4 text-xl font-bold text-blue-800 md:text-2xl">
        📅 Booking Lapangan
      </h1>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* FORM BOOKING */}
        <div className="space-y-4 rounded-xl border bg-white p-5 shadow">
          {/* TANGGAL */}
          <div>
            <label className="text-sm text-gray-600">
              Pilih Tanggal
            </label>

            <Input
              type="date"
              className="mt-1"
              value={date}
              min={today}
              max={maxDate}
              onChange={(event) => {
                setDate(event.target.value);
              }}
            />
          </div>

          {/* PILIH LAPANGAN */}
          <div>
            <label className="text-sm text-gray-600">
              Pilih Lapangan
            </label>

            <select
              className="mt-1 w-full rounded-lg border px-3 py-3"
              value={fieldId}
              onChange={(event) => {
                setFieldId(event.target.value);
              }}
            >
              <option value="">-- Pilih Lapangan --</option>

              {fields.map((field) => (
                <option key={field.id} value={field.id}>
                  {field.name}
                </option>
              ))}
            </select>
          </div>

          {/* HARGA LAPANGAN */}
          {selectedField && (
            <p className="text-sm text-gray-700">
              💰 Harga normal:{" "}
              <span className="font-semibold text-green-700">
                {formatRupiah(originalPrice)} / jam
              </span>
            </p>
          )}

          {/* JAM BOOKING */}
          <div>
            <label className="text-sm text-gray-600">
              Jam Booking
            </label>

            <select
              className="mt-1 w-full rounded-lg border px-3 py-3"
              value={slot}
              onChange={(event) => {
                setSlot(event.target.value);
              }}
            >
              <option value="">-- Pilih Jam --</option>

              {avail.map((item) => (
                <option
                  key={item.start}
                  value={`${item.start}|${item.end}`}
                  disabled={item.status !== "Tersedia"}
                >
                  {item.label} — {item.status}
                </option>
              ))}
            </select>
          </div>

          {/* RINCIAN BOOKING */}
          {selectedField && slot && (
            <div className="space-y-4 rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
              <h2 className="font-semibold text-gray-800">
                🧾 Rincian Booking
              </h2>

              <div className="flex justify-between gap-3 text-sm">
                <span className="text-gray-600">
                  Harga normal
                </span>

                <span className="font-medium text-gray-900">
                  {formatRupiah(originalPrice)}
                </span>
              </div>

              {memberLoading ? (
                <p className="text-sm text-gray-500">
                  Memeriksa status member...
                </p>
              ) : isMember === null ? (
                <p className="text-sm text-red-600">
                  Status member gagal diverifikasi. Muat ulang
                  halaman atau login kembali.
                </p>
              ) : (
                <>
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-green-700">
                      Diskon member (10%)
                    </span>

                    <span className="font-semibold text-green-700">
                      {isMember ? "−" : ""}
                      {formatRupiah(discount)}
                    </span>
                  </div>

                  {!isMember && (
                    <p className="text-xs text-gray-500">
                      Akun ini tidak memiliki status member aktif.
                    </p>
                  )}

                  <div className="border-t border-indigo-100 pt-3">
                    <div className="flex justify-between gap-3">
                      <span className="font-semibold text-gray-800">
                        Total setelah diskon
                      </span>

                      <span className="text-lg font-bold text-indigo-700">
                        {formatRupiah(total)}
                      </span>
                    </div>
                  </div>

                  {/* PILIHAN PEMBAYARAN */}
                  <div className="space-y-3">
                    <h3 className="font-semibold text-gray-800">
                      Pilih Metode Pembayaran
                    </h3>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {/* PILIH DP */}
                      <button
                        type="button"
                        onClick={() => setPaymentType("DP")}
                        className={`rounded-lg border-2 p-3 text-left transition ${
                          paymentType === "DP"
                            ? "border-indigo-600 bg-indigo-50"
                            : "border-gray-300 bg-white hover:border-indigo-300"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                              paymentType === "DP"
                                ? "border-indigo-600"
                                : "border-gray-400"
                            }`}
                          >
                            {paymentType === "DP" && (
                              <span className="h-2 w-2 rounded-full bg-indigo-600" />
                            )}
                          </span>

                          <span className="font-semibold text-gray-800">
                            Bayar DP 30%
                          </span>
                        </div>

                        <p className="mt-2 text-xl font-bold text-indigo-800">
                          {formatRupiah(dpAmount)}
                        </p>

                        <p className="mt-1 text-xs text-gray-600">
                          Sisa pembayaran:{" "}
                          {formatRupiah(remainingAfterDP)}
                        </p>
                      </button>

                      {/* PILIH FULL */}
                      <button
                        type="button"
                        onClick={() => setPaymentType("FULL")}
                        className={`rounded-lg border-2 p-3 text-left transition ${
                          paymentType === "FULL"
                            ? "border-indigo-600 bg-indigo-50"
                            : "border-gray-300 bg-white hover:border-indigo-300"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                              paymentType === "FULL"
                                ? "border-indigo-600"
                                : "border-gray-400"
                            }`}
                          >
                            {paymentType === "FULL" && (
                              <span className="h-2 w-2 rounded-full bg-indigo-600" />
                            )}
                          </span>

                          <span className="font-semibold text-gray-800">
                            Bayar Penuh
                          </span>
                        </div>

                        <p className="mt-2 text-xl font-bold text-indigo-800">
                          {formatRupiah(total)}
                        </p>

                        <p className="mt-1 text-xs text-gray-600">
                          Bayar seluruh tagihan sekaligus.
                        </p>
                      </button>
                    </div>

                    {/* NOMINAL PEMBAYARAN */}
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-white p-3">
                      <span className="text-sm text-gray-600">
                        Nominal dibayar sekarang
                      </span>

                      <span className="text-lg font-bold text-indigo-800">
                        {formatRupiah(paymentAmount)}
                      </span>
                    </div>

                    <p className="text-xs text-gray-600">
                      {paymentType === "DP"
                        ? `Kamu membayar DP 30% terlebih dahulu. Sisa ${formatRupiah(remainingAfterDP)} dapat dilunasi melalui Riwayat Booking setelah pembayaran DP berhasil.`
                        : "Kamu membayar seluruh tagihan sekaligus. Setelah berhasil, booking dinyatakan lunas."}
                    </p>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TOMBOL BOOKING DAN BAYAR */}
          <Button
            className="w-full bg-indigo-600 py-3 text-base hover:bg-indigo-700"
            onClick={submit}
            disabled={
              loading ||
              !snapReady ||
              memberLoading ||
              isMember === null ||
              sessionStatus !== "authenticated" ||
              !fieldId ||
              !slot
            }
          >
            {loading
              ? "Memproses..."
              : !snapReady
                ? "Menyiapkan Pembayaran..."
                : paymentType === "DP"
                  ? `Booking & Bayar DP ${formatRupiah(dpAmount)}`
                  : `Booking & Bayar Penuh ${formatRupiah(total)}`}
          </Button>

          {!snapReady && (
            <p className="text-center text-xs text-amber-600">
              Menghubungkan ke sistem pembayaran Midtrans...
            </p>
          )}
        </div>

        {/* JADWAL LAPANGAN */}
        <div className="rounded-xl border bg-white p-5 shadow">
          <div className="mb-3 font-semibold">
            🗓️ Jadwal Lapangan Hari Ini
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="min-w-[350px] w-full text-sm">
              <thead>
                <tr className="bg-gray-100 text-left">
                  <th className="p-2">Jam</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>

              <tbody>
                {avail.length > 0 ? (
                  avail.map((item) => (
                    <tr key={item.start} className="border-t">
                      <td className="p-2">{item.label}</td>

                      <td className="p-2">
                        <span
                          className={`rounded px-2 py-1 text-xs ${
                            item.status === "Tersedia"
                              ? "bg-green-100 text-green-700"
                              : item.status === "Pending"
                                ? "bg-yellow-100 text-yellow-700"
                                : item.status === "Lewat Waktu"
                                  ? "bg-gray-200 text-gray-600"
                                  : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={2}
                      className="py-3 text-center text-gray-400"
                    >
                      Pilih lapangan untuk melihat jadwal.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
