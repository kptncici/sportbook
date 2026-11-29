
"use client";

import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { Button } from "@/components/ui/button";

interface FieldForm {
  name: string;
  location: string;
  price: string;
  image: string;
  type: string;
  description: string;
  facilities: string;
  durationMinutes: string;
}

const initialForm: FieldForm = {
  name: "",
  location: "",
  price: "",
  image: "",
  type: "",
  description: "",
  facilities: "",
  durationMinutes: "60",
};

// ==========================================
// MEMBACA RESPONS API
// ==========================================
async function readApiResponse(response: Response) {
  const text = await response.text();

  let data: any;

  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      text || `Respons server tidak valid (${response.status}).`
    );
  }

  if (!response.ok) {
    throw new Error(
      data.message ||
        data.error ||
        `Permintaan gagal (${response.status}).`
    );
  }

  return data;
}

// ==========================================
// FORMAT HARGA RUPIAH
// ==========================================
function formatPrice(value: number | string) {
  const raw = String(value).replace(/[^\d]/g, "");

  return raw.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// ==========================================
// NORMALISASI FASILITAS
// ==========================================
function normalizeFacilities(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter(Boolean)
      .join(", ");
  }

  if (typeof value === "string") {
    return value;
  }

  return "";
}

export default function EditFieldPage() {
  const router = useRouter();
  const params = useParams();

  const id = Array.isArray(params.id)
    ? params.id[0]
    : params.id;

  const [form, setForm] = useState<FieldForm>(initialForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // ==========================================
  // FORMAT INPUT HARGA
  // ==========================================
  function handlePriceInput(value: string) {
    setForm((previous) => ({
      ...previous,
      price: formatPrice(value),
    }));
  }

  // ==========================================
  // VALIDASI URL GAMBAR
  // ==========================================
  function isValidImageUrl(value: string) {
    if (!value.trim()) return true;

    try {
      const url = new URL(value.trim());

      return ["http:", "https:"].includes(url.protocol);
    } catch {
      return false;
    }
  }

  // ==========================================
  // MENGAMBIL DATA LAPANGAN
  // ==========================================
  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }

    let active = true;

    async function fetchField() {
      try {
        setLoading(true);

        // Gunakan endpoint detail berdasarkan ID
        const response = await fetch(
          `/api/fields/${encodeURIComponent(String(id))}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        const data = await readApiResponse(response);

        // API GET detail mengembalikan objek field
        const field = data.field ?? data;

        if (!field || !field.id) {
          throw new Error("Data lapangan tidak ditemukan.");
        }

        if (!active) return;

        setForm({
          name: field.name ?? "",
          location: field.location ?? "",
          price: formatPrice(field.price ?? ""),
          image: field.image ?? "",
          type: field.type ?? "",
          description: field.description ?? "",
          facilities: normalizeFacilities(field.facilities),
          durationMinutes: String(field.durationMinutes ?? 60),
        });
      } catch (error) {
        console.error("FETCH FIELD ERROR:", error);

        if (active) {
          alert(
            error instanceof Error
              ? error.message
              : "Gagal mengambil data lapangan."
          );

          router.push("/dashboard/admin/fields");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchField();

    return () => {
      active = false;
    };
  }, [id, router]);

  // ==========================================
  // MENYIMPAN PERUBAHAN LAPANGAN
  // ==========================================
  async function updateField() {
    if (saving) return;

    if (!id) {
      alert("ID lapangan tidak ditemukan.");
      return;
    }

    const rawPrice = Number(form.price.replace(/\./g, ""));
    const duration = Number(form.durationMinutes);

    // Validasi nama
    if (!form.name.trim()) {
      alert("Nama lapangan wajib diisi.");
      return;
    }

    // Validasi harga
    if (!Number.isSafeInteger(rawPrice) || rawPrice <= 0) {
      alert("Harga lapangan tidak valid.");
      return;
    }

    // Validasi durasi
    if (
      !Number.isInteger(duration) ||
      duration <= 0 ||
      duration > 1440
    ) {
      alert("Durasi penyewaan tidak valid.");
      return;
    }

    // Validasi gambar
    if (!isValidImageUrl(form.image)) {
      alert("URL gambar harus menggunakan HTTP atau HTTPS yang valid.");
      return;
    }

    // Data yang dikirim ke API
    const payload = {
      name: form.name.trim(),
      location: form.location.trim() || null,
      price: rawPrice,
      image: form.image.trim() || null,
      type: form.type.trim() || null,
      description: form.description.trim() || null,
      facilities: form.facilities
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      durationMinutes: duration,
    };

    try {
      setSaving(true);

      // Gunakan endpoint PUT berdasarkan ID
      const response = await fetch(
        `/api/fields/${encodeURIComponent(String(id))}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        }
      );

      const result = await readApiResponse(response);

      console.log("UPDATE FIELD SUCCESS:", result);

      alert(
        result.message ||
          "Informasi lapangan berhasil diperbarui!"
      );

      router.push("/dashboard/admin/fields");
      router.refresh();
    } catch (error) {
      console.error("UPDATE FIELD ERROR:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal memperbarui lapangan."
      );
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // TAMPILAN LOADING
  // ==========================================
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="text-center">
          <p className="font-medium text-gray-700">
            Memuat data lapangan...
          </p>

          <p className="mt-1 text-sm text-gray-400">
            Mohon tunggu sebentar.
          </p>
        </div>
      </div>
    );
  }

  // ==========================================
  // HALAMAN EDIT LAPANGAN
  // ==========================================
  return (
    <div className="min-h-screen space-y-6 bg-gray-50 p-6">

      {/* HEADER */}
      <div>
        <h1 className="text-2xl font-bold text-gray-800">
          Edit Lapangan
        </h1>

        <p className="mt-1 text-sm text-gray-500">
          Perbarui informasi, fasilitas, harga, dan durasi lapangan.
        </p>
      </div>

      {/* FORM EDIT */}
      <div className="rounded-xl border bg-white p-5 shadow">

        <h2 className="mb-4 text-lg font-semibold text-gray-800">
          Informasi Lapangan
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

          {/* NAMA LAPANGAN */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Nama Lapangan *
            </label>

            <input
              type="text"
              className="w-full rounded-lg border p-2"
              value={form.name}
              onChange={(e) =>
                setForm({
                  ...form,
                  name: e.target.value,
                })
              }
              placeholder="Nama lapangan"
            />
          </div>

          {/* JENIS LAPANGAN */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Jenis Lapangan
            </label>

            <select
              className="w-full rounded-lg border p-2"
              value={form.type}
              onChange={(e) =>
                setForm({
                  ...form,
                  type: e.target.value,
                })
              }
            >
              <option value="">Pilih jenis lapangan</option>
              <option value="Futsal">Futsal</option>
              <option value="Sepak Bola">Sepak Bola</option>
              <option value="Basket">Basket</option>
              <option value="Badminton">Badminton</option>
              <option value="Tenis">Tenis</option>
              <option value="Voli">Voli</option>
              <option value="Mini Soccer">Mini Soccer</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>

          {/* LOKASI */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Lokasi
            </label>

            <input
              type="text"
              className="w-full rounded-lg border p-2"
              value={form.location}
              onChange={(e) =>
                setForm({
                  ...form,
                  location: e.target.value,
                })
              }
              placeholder="Alamat atau lokasi lapangan"
            />
          </div>

          {/* HARGA */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Harga Sewa *
            </label>

            <input
              type="text"
              inputMode="numeric"
              className="w-full rounded-lg border p-2"
              value={form.price}
              onChange={(e) => handlePriceInput(e.target.value)}
              placeholder="Contoh: 200.000"
            />
          </div>

          {/* DURASI */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Durasi Penyewaan
            </label>

            <select
              className="w-full rounded-lg border p-2"
              value={form.durationMinutes}
              onChange={(e) =>
                setForm({
                  ...form,
                  durationMinutes: e.target.value,
                })
              }
            >
              <option value="30">30 Menit</option>
              <option value="60">1 Jam</option>
              <option value="90">1 Jam 30 Menit</option>
              <option value="120">2 Jam</option>
              <option value="180">3 Jam</option>
            </select>
          </div>

          {/* GAMBAR */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              URL Gambar Lapangan
            </label>

            <input
              type="url"
              className="w-full rounded-lg border p-2"
              value={form.image}
              onChange={(e) =>
                setForm({
                  ...form,
                  image: e.target.value,
                })
              }
              placeholder="https://contoh.com/lapangan.jpg"
            />
          </div>

          {/* FASILITAS */}
          <div className="md:col-span-2">
            <label className="mb-1 block text-sm font-medium">
              Fasilitas Lapangan
            </label>

            <input
              type="text"
              className="w-full rounded-lg border p-2"
              value={form.facilities}
              onChange={(e) =>
                setForm({
                  ...form,
                  facilities: e.target.value,
                })
              }
              placeholder="Parkir, Toilet, Ruang Ganti, WiFi"
            />

            <p className="mt-1 text-xs text-gray-500">
              Pisahkan setiap fasilitas menggunakan tanda koma.
            </p>
          </div>

          {/* DESKRIPSI */}
          <div className="md:col-span-2">
            <label className="mb-1 block text-sm font-medium">
              Deskripsi Lapangan
            </label>

            <textarea
              className="min-h-28 w-full rounded-lg border p-2"
              value={form.description}
              onChange={(e) =>
                setForm({
                  ...form,
                  description: e.target.value,
                })
              }
              placeholder="Jelaskan kondisi dan keunggulan lapangan..."
            />
          </div>
        </div>

        {/* TOMBOL AKSI */}
        <div className="mt-6 flex flex-wrap gap-3">

          <Button
            onClick={updateField}
            disabled={saving}
          >
            {saving ? "Menyimpan..." : "Simpan Perubahan"}
          </Button>

          <Button
            onClick={() =>
              router.push("/dashboard/admin/fields")
            }
            disabled={saving}
            className="bg-gray-500 hover:bg-gray-600"
          >
            Kembali
          </Button>

        </div>
      </div>
    </div>
  );
}
