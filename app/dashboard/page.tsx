
"use client";

import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  Clock,
  CheckCircle,
  XCircle,
} from "lucide-react";
import LogoutButton from "@/components/LogoutButton";

interface Booking {
  id: string;
  date: string;
  timeStart: string;
  timeEnd: string;
  status: string;
  paymentStatus?: string | null;
  field: {
    name: string;
  };
}

export default function DashboardHome() {
  const { data: session } = useSession();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  // MEMUAT DATA BOOKING
  useEffect(() => {
    if (!session?.user?.id) return;

    let active = true;

    async function loadBookings() {
      try {
        setLoading(true);

        const res = await fetch(
          `/api/bookings/history?userId=${encodeURIComponent(
            session!.user!.id!
          )}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (!res.ok) {
          throw new Error("Gagal mengambil data booking.");
        }

        const data = await res.json();

        if (active) {
          setBookings(Array.isArray(data) ? data : []);
        }
      } catch (error) {
        console.error("Dashboard booking error:", error);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadBookings();

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  // STATUS BOOKING
  const isApproved = (booking: Booking) =>
    ["APPROVED", "PAID"].includes(booking.status);

  const isRejected = (booking: Booking) =>
    ["REJECTED", "CANCELED"].includes(booking.status);

  // STATISTIK
  const approvedCount = bookings.filter(isApproved).length;

  const pendingCount = bookings.filter(
    (booking) => booking.status === "PENDING"
  ).length;

  const rejectedCount = bookings.filter(isRejected).length;

  // JADWAL TERDEKAT
  const upcoming = bookings
    .filter((booking) => !isRejected(booking))
    .sort((a, b) => {
      const dateA = `${a.date.slice(0, 10)}T${a.timeStart}`;
      const dateB = `${b.date.slice(0, 10)}T${b.timeStart}`;

      return dateA.localeCompare(dateB);
    })[0];

  // LABEL STATUS
  function getStatusLabel(booking: Booking) {
    switch (booking.status) {
      case "APPROVED":
        return "✔ Disetujui";

      case "PAID":
        return "✔ Lunas";

      case "PENDING":
        return "⏳ Menunggu Persetujuan";

      case "REJECTED":
        return "✖ Ditolak";

      case "CANCELED":
        return "✖ Dibatalkan";

      default:
        return booking.status;
    }
  }

  function getStatusColor(booking: Booking) {
    switch (booking.status) {
      case "APPROVED":
      case "PAID":
        return "text-green-600";

      case "PENDING":
        return "text-yellow-600";

      case "REJECTED":
      case "CANCELED":
        return "text-red-600";

      default:
        return "text-gray-600";
    }
  }

  return (
    <div className="space-y-6 pb-24 md:pb-6 max-w-5xl mx-auto w-full">

      {/* HEADER */}
      <div className="flex justify-between items-center mb-3">
        <div>
          <h1 className="text-2xl font-bold">
            Halo, {session?.user?.name || "User"} 👋
          </h1>

          <p className="text-gray-500 text-sm">
            Selamat datang di SportBook
          </p>
        </div>

        <div className="hidden md:block">
          <LogoutButton />
        </div>
      </div>

      {/* STATISTIK */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">

        {/* DISETUJUI */}
        <div className="bg-white p-4 rounded-xl border shadow-sm text-center">
          <CheckCircle className="mx-auto text-green-600 mb-1" />

          <div className="font-bold text-lg">
            {loading ? "..." : approvedCount}
          </div>

          <div className="text-xs text-gray-500">
            Disetujui
          </div>
        </div>

        {/* MENUNGGU */}
        <div className="bg-white p-4 rounded-xl border shadow-sm text-center">
          <Clock className="mx-auto text-yellow-600 mb-1" />

          <div className="font-bold text-lg">
            {loading ? "..." : pendingCount}
          </div>

          <div className="text-xs text-gray-500">
            Menunggu
          </div>
        </div>

        {/* DITOLAK */}
        <div className="bg-white p-4 rounded-xl border shadow-sm text-center">
          <XCircle className="mx-auto text-red-600 mb-1" />

          <div className="font-bold text-lg">
            {loading ? "..." : rejectedCount}
          </div>

          <div className="text-xs text-gray-500">
            Ditolak
          </div>
        </div>

      </div>

      {/* JADWAL TERDEKAT */}
      <div className="bg-white p-6 rounded-xl border shadow-sm">

        <h2 className="font-semibold mb-3 flex items-center gap-2">
          <CalendarDays size={18} />
          Jadwal Terdekat
        </h2>

        {loading ? (
          <p className="text-gray-500 text-sm">
            Memuat jadwal booking...
          </p>
        ) : upcoming ? (
          <div className="text-sm space-y-1">

            <div className="font-semibold break-words">
              {upcoming.field?.name ?? "-"}
            </div>

            <div>
              {upcoming.date.slice(0, 10)}
            </div>

            <div className="text-gray-600">
              {upcoming.timeStart} - {upcoming.timeEnd}
            </div>

            <span
              className={`text-xs font-bold ${getStatusColor(
                upcoming
              )}`}
            >
              {getStatusLabel(upcoming)}
            </span>

          </div>
        ) : (
          <p className="text-gray-500 text-sm">
            Belum ada jadwal aktif.
          </p>
        )}

        {/* TOMBOL */}
        <div className="flex flex-col sm:flex-row gap-3 mt-4">

          <Link
            href="/dashboard/booking"
            className="flex-1 text-center px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700"
          >
            + Booking Lapangan
          </Link>

          <Link
            href="/dashboard/history"
            className="flex-1 text-center px-4 py-2 border rounded-lg text-sm hover:bg-gray-100"
          >
            Lihat Riwayat
          </Link>

        </div>
      </div>

    </div>
  );
}
