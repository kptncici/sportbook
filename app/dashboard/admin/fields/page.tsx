
"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import LogoutButton from "@/components/LogoutButton";

interface Field {
  id: string;
  name: string;
  location: string | null;
  price: number;
  image: string | null;
  type: string | null;
  description: string | null;
  facilities: string[];
  durationMinutes: number | null;
}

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

function formatRupiah(value: number | string) {
  const number = Number(value);

  if (!Number.isFinite(number)) return "Rp 0";

  return `Rp ${number.toLocaleString("id-ID")}`;
}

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

function normalizeFacilities(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item).trim())
      .filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

export default function FieldsPage() {
  const [fields, setFields] = useState<Field[]>([]);
  const [form, setForm] = useState<FieldForm>(initialForm);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // ==========================================
  // MEMUAT DATA LAPANGAN
  // ==========================================
  async function loadFields() {
    try {
      setLoading(true);

      const response = await fetch("/api/fields", {
        method: "GET",
        cache: "no-store",
      });

      const data = await readApiResponse(response);

      if (!Array.isArray(data)) {
        throw new Error("Format data lapangan tidak sesuai.");
      }

      const normalized: Field[] = data.map((item: any) => ({
        id: String(item.id),
        name: item.name ?? "",
        location: item.location ?? null,
        price: Number(item.price ?? 0),
        image: item.image ?? null,
        type: item.type ?? null,
        description: item.description ?? null,
        facilities: normalizeFacilities(item.facilities),
        durationMinutes:
          item.durationMinutes == null
            ? null
            : Number(item.durationMinutes),
      }));

      setFields(normalized);
    } catch (error) {
      console.error("LOAD FIELDS ERROR:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal memuat data lapangan."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFields();
  }, []);

  // ==========================================
  // FORMAT INPUT HARGA
  // ==========================================
  function handlePriceInput(value: string) {
    const raw = value.replace(/[^\d]/g, "");

    const formatted = raw.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

    setForm((previous) => ({
      ...previous,
      price: formatted,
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
  // TAMBAH LAPANGAN
  // ==========================================
  async function saveField() {
    if (saving) return;

    const rawPrice = Number(form.price.replace(/\./g, ""));
    const duration = Number(form.durationMinutes);

    if (!form.name.trim()) {
      alert("Nama lapangan wajib diisi.");
      return;
    }

    if (!Number.isSafeInteger(rawPrice) || rawPrice <= 0) {
      alert("Harga lapangan tidak valid.");
      return;
    }

    if (
      !Number.isInteger(duration) ||
      duration <= 0 ||
      duration > 1440
    ) {
      alert("Durasi penyewaan tidak valid.");
      return;
    }

    if (!isValidImageUrl(form.image)) {
      alert("URL gambar harus menggunakan HTTP atau HTTPS yang valid.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      location: form.location.trim() || null,
      price: rawPrice,
      image: form.image.trim() || null,
      type: form.type.trim() || null,
      description: form.description.trim() || null,
      facilities: normalizeFacilities(form.facilities),
      durationMinutes: duration,
    };

    try {
      setSaving(true);

      const response = await fetch("/api/fields", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await readApiResponse(response);

      console.log("FIELD CREATED:", result);

      alert("Lapangan berhasil ditambahkan!");

      setForm(initialForm);

      await loadFields();
    } catch (error) {
      console.error("SAVE FIELD ERROR:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal menyimpan lapangan."
      );
    } finally {
      setSaving(false);
    }
  }

  // ==========================================
  // HAPUS LAPANGAN
  // ID DIAMBIL DARI PARAMETER URL
  // ==========================================
  async function deleteField(id: string) {
    if (deletingId) return;

    const confirmed = confirm(
      "Apakah kamu yakin ingin menghapus lapangan ini?"
    );

    if (!confirmed) return;

    try {
      setDeletingId(id);

      const response = await fetch(
        `/api/fields/${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        }
      );

      const result = await readApiResponse(response);

      console.log("FIELD DELETED:", result);

      alert(result.message || "Lapangan berhasil dihapus.");

      await loadFields();
    } catch (error) {
      console.error("DELETE FIELD ERROR:", error);

      alert(
        error instanceof Error
          ? error.message
          : "Gagal menghapus lapangan."
      );
    } finally {
      setDeletingId(null);
    }
  }

  // ==========================================
  // TAMPILAN HALAMAN
  // ==========================================
  return (
    <div className="min-h-screen space-y-6 bg-gray-50 p-6">

      {/* HEADER */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">
            Manajemen Lapangan
          </h1>

          <p className="mt-1 text-sm text-gray-500">
            Kelola informasi, fasilitas, harga, dan durasi lapangan.
          </p>
        </div>

        <LogoutButton />
      </div>

      {/* FORM TAMBAH LAPANGAN */}
      <div className="rounded-xl border bg-white p-5 shadow">
        <h2 className="mb-4 text-lg font-semibold text-gray-800">
          Tambah Lapangan
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

          {/* NAMA */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Nama Lapangan *
            </label>

            <input
              type="text"
              className="w-full rounded-lg border p-2"
              placeholder="Contoh: Lapangan Futsal A"
              value={form.name}
              onChange={(e) =>
                setForm({ ...form, name: e.target.value })
              }
            />
          </div>

          {/* JENIS */}
          <div>
            <label className="mb-1 block text-sm font-medium">
              Jenis Lapangan
            </label>

            <select
              className="w-full rounded-lg border p-2"
              value={form.type}
              onChange={(e) =>
                setForm({ ...form, type: e.target.value })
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
              placeholder="Alamat atau lokasi lapangan"
              value={form.location}
              onChange={(e) =>
                setForm({ ...form, location: e.target.value })
              }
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
              placeholder="Contoh: 200.000"
              value={form.price}
              onChange={(e) => handlePriceInput(e.target.value)}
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
              placeholder="https://contoh.com/lapangan.jpg"
              value={form.image}
              onChange={(e) =>
                setForm({ ...form, image: e.target.value })
              }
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
              placeholder="Parkir, Toilet, Ruang Ganti, WiFi"
              value={form.facilities}
              onChange={(e) =>
                setForm({ ...form, facilities: e.target.value })
              }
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
              className="min-h-24 w-full rounded-lg border p-2"
              placeholder="Jelaskan kondisi dan keunggulan lapangan..."
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
            />
          </div>
        </div>

        <div className="mt-5">
          <Button
            onClick={saveField}
            disabled={saving || loading}
          >
            {saving ? "Menyimpan..." : "Simpan Lapangan"}
          </Button>
        </div>
      </div>

      {/* DAFTAR LAPANGAN */}
      <div className="overflow-x-auto rounded-xl border bg-white shadow">

        <div className="border-b p-5">
          <h2 className="text-lg font-semibold text-gray-800">
            Daftar Lapangan
          </h2>

          <p className="text-sm text-gray-500">
            Total {fields.length} lapangan terdaftar.
          </p>
        </div>

        <table className="w-full min-w-[950px] text-sm">
          <thead className="border-b bg-gray-100">
            <tr>
              <th className="p-3 text-left">Nama Lapangan</th>
              <th className="p-3 text-left">Jenis</th>
              <th className="p-3 text-left">Lokasi</th>
              <th className="p-3 text-left">Harga</th>
              <th className="p-3 text-left">Durasi</th>
              <th className="p-3 text-left">Fasilitas</th>
              <th className="p-3 text-left">Aksi</th>
            </tr>
          </thead>

          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="p-5 text-center text-gray-500">
                  Memuat data lapangan...
                </td>
              </tr>
            )}

            {!loading && fields.length === 0 && (
              <tr>
                <td colSpan={7} className="p-5 text-center text-gray-500">
                  Belum ada lapangan.
                </td>
              </tr>
            )}

            {!loading &&
              fields.map((field) => (
                <tr
                  key={field.id}
                  className="border-b hover:bg-gray-50"
                >
                  <td className="p-3 font-medium">
                    {field.name}
                  </td>

                  <td className="p-3">
                    {field.type || "-"}
                  </td>

                  <td className="p-3">
                    {field.location || "-"}
                  </td>

                  <td className="whitespace-nowrap p-3 font-semibold">
                    {formatRupiah(field.price)}
                  </td>

                  <td className="whitespace-nowrap p-3">
                    {field.durationMinutes
                      ? `${field.durationMinutes} menit`
                      : "-"}
                  </td>

                  <td className="max-w-xs p-3">
                    {field.facilities.length > 0
                      ? field.facilities.join(", ")
                      : "-"}
                  </td>

                  <td className="p-3">
                    <div className="flex items-center gap-3">

                      <a
                        href={`/dashboard/admin/fields/${field.id}/edit`}
                        className="text-blue-600 hover:underline"
                      >
                        Edit
                      </a>

                      <Button
                        onClick={() => deleteField(field.id)}
                        disabled={deletingId === field.id}
                        className="bg-red-600 text-xs text-white hover:bg-red-700"
                      >
                        {deletingId === field.id
                          ? "Menghapus..."
                          : "Hapus"}
                      </Button>

                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
