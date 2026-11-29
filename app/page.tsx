
"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";

const slides = ["/w4.jpeg", "/w5.jpeg"];

type Field = {
  id: string;
  name: string;
  location?: string | null;
  price: number;
  image?: string | null;

  // Opsional: akan tampil jika API/database sudah menyediakannya.
  type?: string | null;
  category?: string | null;
  description?: string | null;
  facilities?: string[] | string | null;
  durationMinutes?: number | null;
};

type Availability = {
  start: string;
  end: string;
  label: string;
  status: string;
};

function getLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatRupiah(amount: number) {
  return `Rp ${amount.toLocaleString("id-ID")}`;
}

function getFacilities(facilities?: string[] | string | null) {
  if (Array.isArray(facilities)) {
    return facilities.filter(
      (item) => typeof item === "string" && item.trim()
    );
  }

  if (typeof facilities === "string" && facilities.trim()) {
    return facilities
      .split(/[,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function getFieldType(field: Field) {
  return field.type || field.category || "Belum diatur admin";
}

function getDurationText(field: Field) {
  if (
    typeof field.durationMinutes === "number" &&
    field.durationMinutes > 0
  ) {
    if (field.durationMinutes % 60 === 0) {
      return `${field.durationMinutes / 60} jam`;
    }

    return `${field.durationMinutes} menit`;
  }

  return "Per slot jadwal";
}

function statusClass(status: string) {
  switch (status.toLowerCase()) {
    case "tersedia":
      return "bg-green-100 text-green-800";

    case "pending":
      return "bg-yellow-100 text-yellow-800";

    case "booked":
    case "approved":
    case "paid":
      return "bg-red-100 text-red-800";

    case "lewat waktu":
      return "bg-gray-200 text-gray-600";

    default:
      return "bg-red-100 text-red-800";
  }
}

export default function PortalPage() {
  const router = useRouter();

  const [current, setCurrent] = useState(0);

  const [fields, setFields] = useState<Field[]>([]);
  const [fieldsLoading, setFieldsLoading] = useState(true);
  const [fieldsError, setFieldsError] = useState("");

  const [selectedField, setSelectedField] = useState("");
  const [date, setDate] = useState(() =>
    getLocalDate(new Date())
  );

  const [availability, setAvailability] = useState<Availability[]>([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [reloadSchedule, setReloadSchedule] = useState(0);

  const today = getLocalDate(new Date());

  const maxDate = (() => {
    const limit = new Date();
    limit.setDate(limit.getDate() + 30);
    return getLocalDate(limit);
  })();

  const activeField = fields.find(
    (field) => field.id === selectedField
  );

  // =====================================================
  // SLIDER GAMBAR
  // =====================================================
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrent((prev) => (prev + 1) % slides.length);
    }, 3000);

    return () => clearInterval(timer);
  }, []);

  // =====================================================
  // AMBIL DATA LAPANGAN
  // =====================================================
  const loadFields = useCallback(async () => {
    try {
      setFieldsLoading(true);
      setFieldsError("");

      const response = await fetch("/api/fields", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error("Gagal mengambil data lapangan.");
      }

      const data: Field[] = await response.json();

      if (!Array.isArray(data)) {
        throw new Error("Format data lapangan tidak valid.");
      }

      setFields(data);

      setSelectedField((previous) => {
        if (previous && data.some((field) => field.id === previous)) {
          return previous;
        }

        return data[0]?.id ?? "";
      });
    } catch (error) {
      console.error("Gagal memuat lapangan:", error);
      setFieldsError(
        "Data lapangan belum dapat dimuat. Silakan coba kembali."
      );
    } finally {
      setFieldsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFields();
  }, [loadFields]);

  // =====================================================
  // AMBIL JADWAL LAPANGAN
  // =====================================================
  useEffect(() => {
    let cancelled = false;

    setAvailability([]);
    setScheduleError("");

    if (!selectedField || !date) {
      setScheduleLoading(false);
      return;
    }

    async function loadAvailability() {
      setScheduleLoading(true);

      try {
        const response = await fetch("/api/availability", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            date,
            fieldId: selectedField,
          }),
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Gagal mengambil jadwal.");
        }

        const data: Availability[] = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("Format jadwal tidak valid.");
        }

        if (!cancelled) {
          setAvailability(data);
        }
      } catch (error) {
        console.error("Gagal memuat jadwal:", error);

        if (!cancelled) {
          setScheduleError(
            "Jadwal belum dapat dimuat. Silakan coba kembali."
          );
        }
      } finally {
        if (!cancelled) {
          setScheduleLoading(false);
        }
      }
    }

    void loadAvailability();

    return () => {
      cancelled = true;
    };
  }, [selectedField, date, reloadSchedule]);

  // =====================================================
  // PILIH LAPANGAN DAN LIHAT JADWAL
  // =====================================================
  function chooseField(fieldId: string) {
    setSelectedField(fieldId);

    document
      .getElementById("jadwal")
      ?.scrollIntoView({ behavior: "smooth" });
  }

  function retrySchedule() {
    setReloadSchedule((prev) => prev + 1);
  }

  // =====================================================
  // TAMPILAN HALAMAN
  // =====================================================
  return (
    <main className="min-h-screen bg-slate-50 text-slate-800">
      {/* =================================================
          NAVBAR
      ================================================= */}
      <nav className="sticky top-0 z-50 border-b border-white/10 bg-slate-950/95 text-white shadow-lg backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 md:px-8">
          <button
            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: "smooth",
              })
            }
            className="flex items-center gap-2"
            aria-label="Kembali ke atas"
          >
            <Image
              src="/sportbook-logo.png"
              width={42}
              height={42}
              alt="SportBook"
              className="rounded-full"
            />

            <span className="text-xl font-extrabold tracking-wide">
              Sport<span className="text-green-400">Book</span>
            </span>
          </button>

          <div className="flex items-center gap-2">
            <Button
              onClick={() => router.push("/login")}
              className="border border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              Masuk
            </Button>

            <Button
              onClick={() => router.push("/register")}
              className="bg-green-500 font-semibold text-white hover:bg-green-600"
            >
              Daftar
            </Button>
          </div>
        </div>
      </nav>

      {/* =================================================
          HERO DAN SLIDER
      ================================================= */}
      <section
        className="relative flex min-h-[600px] items-center justify-center overflow-hidden bg-cover bg-center py-16 md:min-h-[660px]"
        style={{ backgroundImage: "url('/stadium.jpg')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/65 to-slate-950/95" />

        <div className="relative z-10 mx-auto grid w-full max-w-7xl items-center gap-8 px-5 md:grid-cols-2 md:px-8">
          <div className="text-center text-white md:text-left">
            <div className="mb-6 flex justify-center md:justify-start">
              <Image
                src="/sportbook-logo.png"
                width={115}
                height={115}
                alt="SportBook Logo"
                className="drop-shadow-2xl"
                priority
              />
            </div>

            <p className="mb-4 inline-flex rounded-full border border-green-400/40 bg-green-400/10 px-4 py-2 text-sm font-medium text-green-300">
              ⚽ Platform Booking Lapangan Futsal
            </p>

            <h1 className="text-4xl font-extrabold leading-tight drop-shadow-lg md:text-6xl">
              Main Futsal Lebih Mudah Bersama{" "}
              <span className="text-green-400">SportBook</span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-gray-200 md:mx-0 md:text-lg">
              Temukan lapangan, periksa jadwal yang tersedia,
              ketahui fasilitas dan tarif sewa, lalu rencanakan
              permainanmu dengan lebih praktis.
            </p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row md:justify-start">
              <Button
                onClick={() =>
                  document
                    .getElementById("lapangan")
                    ?.scrollIntoView({ behavior: "smooth" })
                }
                className="rounded-xl bg-green-500 px-7 py-6 text-base font-bold text-white shadow-lg hover:bg-green-600"
              >
                Lihat Lapangan ↓
              </Button>

              <Button
                onClick={() => router.push("/register")}
                className="rounded-xl border border-white/50 bg-white/10 px-7 py-6 text-base font-bold text-white hover:bg-white/20"
              >
                Buat Akun Gratis
              </Button>
            </div>

            <div className="mt-8 flex flex-wrap justify-center gap-5 text-sm text-gray-200 md:justify-start">
              <span>✓ Cek jadwal</span>
              <span>✓ Informasi fasilitas</span>
              <span>✓ Harga transparan</span>
              <span>✓ Pembayaran digital</span>
            </div>
          </div>

          {/* SLIDER */}
          <div className="mx-auto w-full max-w-xl">
            <div className="relative h-[270px] overflow-hidden rounded-3xl border border-white/20 bg-black/20 shadow-2xl md:h-[370px]">
              {slides.map((src, index) => (
                <div
                  key={src}
                  className={`absolute inset-0 transition-opacity duration-700 ${
                    current === index
                      ? "opacity-100"
                      : "pointer-events-none opacity-0"
                  }`}
                >
                  <Image
                    src={src}
                    alt={`Ilustrasi SportBook ${index + 1}`}
                    fill
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-contain p-4"
                    priority={index === 0}
                  />
                </div>
              ))}
            </div>

            <div className="mt-4 flex justify-center gap-2">
              {slides.map((src, index) => (
                <button
                  key={src}
                  onClick={() => setCurrent(index)}
                  aria-label={`Tampilkan gambar ${index + 1}`}
                  aria-pressed={current === index}
                  className={`h-2.5 rounded-full transition-all ${
                    current === index
                      ? "w-9 bg-green-400"
                      : "w-2.5 bg-white/50"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =================================================
          KEUNGGULAN
      ================================================= */}
      <section className="mx-auto grid max-w-7xl gap-4 px-5 py-12 sm:grid-cols-2 md:grid-cols-3 md:px-8">
        <div className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="mb-3 text-3xl">🏟️</div>
          <h2 className="font-bold">Pilihan Lapangan</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            Lihat daftar lapangan, lokasi, jenis lapangan,
            fasilitas, dan tarif sewanya.
          </p>
        </div>

        <div className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="mb-3 text-3xl">🗓️</div>
          <h2 className="font-bold">Cek Jadwal</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            Pilih tanggal untuk mengetahui jam yang tersedia
            sebelum melakukan pemesanan.
          </p>
        </div>

        <div className="rounded-2xl border bg-white p-6 shadow-sm sm:col-span-2 md:col-span-1">
          <div className="mb-3 text-3xl">💳</div>
          <h2 className="font-bold">Pembayaran Fleksibel</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            Setelah booking disetujui admin, pilih pembayaran
            DP 30% atau pembayaran penuh melalui Midtrans.
          </p>
        </div>
      </section>

      {/* =================================================
          DAFTAR LAPANGAN
      ================================================= */}
      <section id="lapangan" className="scroll-mt-20 bg-white py-16">
        <div className="mx-auto max-w-7xl px-5 md:px-8">
          <div className="mb-8 text-center">
            <p className="font-semibold uppercase tracking-widest text-green-600">
              Temukan Lapanganmu
            </p>

            <h2 className="mt-2 text-3xl font-extrabold text-slate-900 md:text-4xl">
              Pilihan Lapangan Futsal
            </h2>

            <p className="mx-auto mt-3 max-w-2xl text-gray-600">
              Ketahui informasi lapangan, fasilitas, tarif sewa,
              dan jadwal sebelum melakukan pemesanan.
            </p>
          </div>

          {fieldsLoading ? (
            <div className="rounded-2xl border bg-slate-50 py-12 text-center text-gray-500">
              Memuat daftar lapangan...
            </div>
          ) : fieldsError ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
              <p>{fieldsError}</p>

              <Button
                onClick={() => void loadFields()}
                className="mt-4 bg-red-600 hover:bg-red-700"
              >
                Coba Lagi
              </Button>
            </div>
          ) : fields.length === 0 ? (
            <div className="rounded-2xl border border-dashed bg-slate-50 p-10 text-center">
              <div className="text-4xl">🏟️</div>
              <h3 className="mt-3 font-bold">
                Belum ada lapangan
              </h3>
              <p className="mt-2 text-sm text-gray-500">
                Daftar lapangan akan ditampilkan setelah admin
                menambahkan data.
              </p>
            </div>
          ) : (
            <div className="mx-auto flex max-w-7xl flex-wrap justify-center gap-6">
              {fields.map((field) => {
                const facilities = getFacilities(field.facilities);

                return (
                  <article
                    key={field.id}
                    className="w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl"
                  >
                    {/* GAMBAR LAPANGAN */}
                    <div className="relative flex h-52 items-center justify-center overflow-hidden bg-gradient-to-br from-green-900 to-slate-900">
                      {field.image ? (
                        <Image
                          src={field.image}
                          alt={field.name}
                          fill
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="object-cover"
                        />
                      ) : (
                        <div className="text-center text-white">
                          <div className="text-6xl">⚽</div>
                          <p className="mt-2 text-sm text-green-100">
                            Lapangan SportBook
                          </p>
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4 pt-10">
                        <span className="rounded-full bg-green-500 px-3 py-1 text-xs font-bold text-white">
                          {getFieldType(field)}
                        </span>
                      </div>
                    </div>

                    <div className="p-5">
                      <h3 className="text-xl font-bold text-slate-900">
                        {field.name}
                      </h3>

                      <p className="mt-2 min-h-10 text-sm text-gray-600">
                        📍 {field.location || "Lokasi belum dicantumkan"}
                      </p>

                      {field.description && (
                        <p className="mt-3 text-sm leading-relaxed text-gray-600">
                          {field.description}
                        </p>
                      )}

                      {/* JENIS LAPANGAN */}
                      <div className="mt-4 rounded-xl bg-slate-50 p-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Jenis lapangan
                        </p>
                        <p className="mt-1 font-semibold text-slate-800">
                          {getFieldType(field)}
                        </p>
                      </div>

                      {/* FASILITAS */}
                      <div className="mt-4">
                        <p className="text-sm font-bold text-slate-800">
                          🧰 Fasilitas
                        </p>

                        {facilities.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {facilities.map((facility, index) => (
                              <span
                                key={`${field.id}-facility-${index}`}
                                className="rounded-full bg-green-50 px-3 py-1.5 text-xs font-medium text-green-800"
                              >
                                ✓ {facility}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-2 text-sm text-gray-500">
                            Informasi fasilitas belum ditambahkan admin.
                          </p>
                        )}
                      </div>

                      {/* TARIF */}
                      <div className="mt-4 border-t pt-4">
                        <p className="text-sm text-gray-500">
                          Harga sewa
                        </p>

                        <p className="mt-1 text-2xl font-extrabold text-green-700">
                          {formatRupiah(field.price)}
                          <span className="text-sm font-medium text-gray-500">
                            {" "}/ jam
                          </span>
                        </p>
                      </div>

                      {/* DURASI */}
                      <div className="mt-3 flex items-center justify-between rounded-lg bg-blue-50 p-3">
                        <span className="text-sm text-blue-900">
                          Durasi penggunaan
                        </span>
                        <span className="text-sm font-bold text-blue-900">
                          {getDurationText(field)}
                        </span>
                      </div>

                      <Button
                        onClick={() => chooseField(field.id)}
                        className="mt-5 w-full rounded-xl bg-slate-900 py-5 font-semibold text-white hover:bg-green-700"
                      >
                        Lihat Jadwal
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* =================================================
          CEK JADWAL PUBLIK
      ================================================= */}
      <section
        id="jadwal"
        className="scroll-mt-20 bg-slate-100 py-16"
      >
        <div className="mx-auto max-w-5xl px-5 md:px-8">
          <div className="mb-8 text-center">
            <p className="font-semibold uppercase tracking-widest text-green-700">
              Periksa Ketersediaan
            </p>

            <h2 className="mt-2 text-3xl font-extrabold text-slate-900 md:text-4xl">
              Jadwal Lapangan
            </h2>

            <p className="mt-3 text-gray-600">
              Pilih lapangan dan tanggal untuk melihat jadwal per jam.
            </p>
          </div>

          <div className="rounded-2xl border bg-white p-5 shadow-sm md:p-7">
            <div className="grid gap-5 md:grid-cols-2">
              {/* PILIH LAPANGAN */}
              <div>
                <label
                  htmlFor="public-field"
                  className="mb-2 block text-sm font-semibold"
                >
                  Pilih Lapangan
                </label>

                <select
                  id="public-field"
                  value={selectedField}
                  onChange={(event) =>
                    setSelectedField(event.target.value)
                  }
                  disabled={fieldsLoading || fields.length === 0}
                  className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
                >
                  <option value="">-- Pilih Lapangan --</option>

                  {fields.map((field) => (
                    <option key={field.id} value={field.id}>
                      {field.name} — {formatRupiah(field.price)}/jam
                    </option>
                  ))}
                </select>
              </div>

              {/* PILIH TANGGAL */}
              <div>
                <label
                  htmlFor="public-date"
                  className="mb-2 block text-sm font-semibold"
                >
                  Pilih Tanggal
                </label>

                <input
                  id="public-date"
                  type="date"
                  value={date}
                  min={today}
                  max={maxDate}
                  onChange={(event) => setDate(event.target.value)}
                  className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 outline-none focus:border-green-500 focus:ring-2 focus:ring-green-100"
                />
              </div>
            </div>

            {/* INFORMASI LAPANGAN TERPILIH */}
            {activeField && (
              <div className="mt-5 rounded-xl bg-green-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900">
                      {activeField.name}
                    </p>
                    <p className="mt-1 text-sm text-gray-600">
                      {activeField.location || "Lokasi belum dicantumkan"}
                    </p>
                    <p className="mt-1 text-xs text-green-800">
                      Jenis: {getFieldType(activeField)}
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-gray-500">
                      Tarif per jam
                    </p>
                    <p className="text-lg font-extrabold text-green-700">
                      {formatRupiah(activeField.price)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* JADWAL */}
            <div className="mt-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-slate-900">
                  Jam Operasional
                </h3>
                <span className="text-xs text-gray-500">
                  08.00–23.00
                </span>
              </div>

              {/* LEGENDA */}
              <div className="mb-5 flex flex-wrap gap-3 text-xs">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-green-500" />
                  Tersedia
                </span>

                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-yellow-400" />
                  Pending
                </span>

                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-red-500" />
                  Sudah dipesan
                </span>

                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-gray-400" />
                  Lewat waktu
                </span>
              </div>

              {scheduleLoading ? (
                <div className="rounded-xl border bg-slate-50 py-10 text-center text-gray-500">
                  Memuat jadwal...
                </div>
              ) : scheduleError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-center text-sm text-red-700">
                  <p>{scheduleError}</p>

                  <Button
                    onClick={retrySchedule}
                    className="mt-3 bg-red-600 hover:bg-red-700"
                  >
                    Muat Ulang Jadwal
                  </Button>
                </div>
              ) : !selectedField ? (
                <div className="rounded-xl border border-dashed py-10 text-center text-gray-500">
                  Pilih lapangan terlebih dahulu untuk melihat jadwal.
                </div>
              ) : availability.length === 0 ? (
                <div className="rounded-xl border bg-slate-50 py-10 text-center text-gray-500">
                  Belum ada informasi jadwal untuk pilihan ini.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {availability.map((item, index) => (
                    <div
                      key={`${item.start}-${item.end}-${index}`}
                      className="rounded-xl border border-gray-200 p-3"
                    >
                      <p className="text-sm font-bold text-slate-800">
                        {item.label}
                      </p>

                      <span
                        className={`mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(
                          item.status
                        )}`}
                      >
                        {item.status === "APPROVED"
                          ? "Booked"
                          : item.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="mt-4 text-xs leading-relaxed text-gray-500">
                Informasi jadwal dapat berubah ketika ada pemesanan
                baru. Pastikan ketersediaan terakhir sebelum melakukan
                booking. Jadwal yang ditampilkan mengikuti slot yang
                tersedia pada sistem.
              </p>
            </div>

            {/* =================================================
                INFORMASI PEMBAYARAN
            ================================================= */}
            <div className="mt-7 rounded-xl border border-indigo-100 bg-indigo-50 p-5">
              <h3 className="font-bold text-indigo-950">
                💳 Informasi Harga dan Pembayaran
              </h3>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-indigo-100 bg-white p-4">
                  <p className="text-sm text-gray-600">
                    Pembayaran DP
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-indigo-700">
                    30%
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    Dari total tagihan setelah diskon.
                  </p>
                </div>

                <div className="rounded-lg border border-indigo-100 bg-white p-4">
                  <p className="text-sm text-gray-600">
                    Sisa pembayaran
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-indigo-700">
                    70%
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    Dibayarkan untuk melunasi tagihan.
                  </p>
                </div>
              </div>

              <ul className="mt-4 space-y-2 text-sm leading-relaxed text-indigo-900">
                <li>
                  • Tarif lapangan dihitung berdasarkan harga yang
                  ditetapkan admin.
                </li>
                <li>
                  • Member mendapatkan diskon 10% sesuai perhitungan
                  sistem setelah login.
                </li>
                <li>
                  • Pelanggan dapat memilih DP 30% atau pembayaran penuh.
                </li>
                <li>
                  • Jika memilih DP, sisa tagihan dapat dilunasi melalui
                  halaman Riwayat Booking.
                </li>
                <li>
                  • Pembayaran dilakukan melalui Midtrans setelah booking
                  disetujui admin.
                </li>
                <li>
                  • Nominal resmi pembayaran dihitung dan divalidasi
                  oleh server.
                </li>
              </ul>
            </div>

            {/* =================================================
                PROSEDUR BOOKING
            ================================================= */}
            <div className="mt-7 rounded-xl border border-green-100 bg-white p-5">
              <h3 className="text-lg font-bold text-slate-900">
                📋 Bagaimana Cara Melakukan Booking?
              </h3>

              <p className="mt-2 text-sm text-gray-600">
                Ikuti tahapan berikut untuk melakukan pemesanan
                lapangan melalui SportBook.
              </p>

              <div className="mt-5 space-y-5">
                {[
                  {
                    number: "01",
                    title: "Daftar atau login",
                    description:
                      "Buat akun SportBook atau masuk menggunakan akun yang sudah terdaftar.",
                  },
                  {
                    number: "02",
                    title: "Pilih lapangan dan jadwal",
                    description:
                      "Tentukan lapangan, tanggal, dan jam penggunaan yang masih tersedia.",
                  },
                  {
                    number: "03",
                    title: "Kirim booking",
                    description:
                      "Kirim permintaan pemesanan dan tunggu persetujuan admin.",
                  },
                  {
                    number: "04",
                    title: "Lakukan pembayaran",
                    description:
                      "Setelah disetujui, pilih pembayaran DP 30% atau pembayaran penuh melalui Midtrans.",
                  },
                  {
                    number: "05",
                    title: "Lunasi pembayaran",
                    description:
                      "Jika memilih DP, buka Riwayat Booking untuk membayar sisa tagihan.",
                  },
                  {
                    number: "06",
                    title: "Datang ke lokasi",
                    description:
                      "Tunjukkan bukti booking kepada petugas dan gunakan lapangan sesuai jadwal.",
                  },
                ].map((step) => (
                  <div
                    key={step.number}
                    className="flex gap-4"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-100 text-sm font-extrabold text-green-800">
                      {step.number}
                    </div>

                    <div>
                      <h4 className="font-bold text-slate-900">
                        {step.title}
                      </h4>
                      <p className="mt-1 text-sm leading-relaxed text-gray-600">
                        {step.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* TOMBOL LOGIN */}
            <Button
              onClick={() => router.push("/login")}
              className="mt-6 w-full rounded-xl bg-green-600 py-6 text-base font-bold text-white hover:bg-green-700"
            >
              Login untuk Booking Sekarang →
            </Button>

            <p className="mt-3 text-center text-xs text-gray-500">
              Belum punya akun?{" "}
              <button
                onClick={() => router.push("/register")}
                className="font-semibold text-green-700 underline"
              >
                Daftar di sini
              </button>
            </p>
          </div>
        </div>
      </section>

      {/* =================================================
          FOOTER
      ================================================= */}
      <footer className="bg-slate-950 px-5 py-10 text-white md:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-5 text-center md:flex-row md:text-left">
          <div className="flex items-center gap-3">
            <Image
              src="/sportbook-logo.png"
              width={48}
              height={48}
              alt="SportBook Logo"
            />

            <div>
              <p className="text-lg font-extrabold">
                Sport<span className="text-green-400">Book</span>
              </p>

              <p className="text-sm text-gray-400">
                Booking lapangan futsal lebih praktis.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-center gap-5 text-sm text-gray-300">
            <button
              onClick={() =>
                document
                  .getElementById("lapangan")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              className="hover:text-green-400"
            >
              Lapangan
            </button>

            <button
              onClick={() =>
                document
                  .getElementById("jadwal")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
              className="hover:text-green-400"
            >
              Jadwal
            </button>

            <button
              onClick={() => router.push("/login")}
              className="hover:text-green-400"
            >
              Login
            </button>
          </div>
        </div>

        <div className="mx-auto mt-8 max-w-7xl border-t border-white/10 pt-5 text-center text-xs text-gray-500">
          © {new Date().getFullYear()} SportBook. Semua hak dilindungi.
        </div>
      </footer>
    </main>
  );
}
