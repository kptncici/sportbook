
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Halaman publik
  const publicRoutes = [
    "/",
    "/login",
    "/register",
    "/forgot-password",
  ];

  // Lewati API, file statis, dan aset Next.js
  if (
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/static") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  // Ambil token autentikasi
  const token = await getToken({
  req: request,
  secret: process.env.NEXTAUTH_SECRET,
  secureCookie: process.env.NODE_ENV === "production",
});

console.log("[AUTH MIDDLEWARE]", {
  pathname,
  tokenExists: !!token,
  tokenRole: token?.role ?? null,
});

  // ==========================================
  // 1. HALAMAN PUBLIK
  // ==========================================
  if (publicRoutes.includes(pathname)) {
    // Belum login: izinkan akses
    if (!token) {
      return NextResponse.next();
    }

    // Sudah login: arahkan berdasarkan role
    if (token.role === "ADMIN") {
      return NextResponse.redirect(
        new URL("/dashboard/admin", request.url)
      );
    }

    return NextResponse.redirect(
      new URL("/dashboard", request.url)
    );
  }

  // ==========================================
  // 2. HALAMAN DASHBOARD (WAJIB LOGIN)
  // ==========================================
  if (pathname.startsWith("/dashboard")) {
    // Belum login: arahkan ke login
    if (!token) {
      return NextResponse.redirect(
        new URL("/login", request.url)
      );
    }

    // Admin tidak boleh masuk dashboard user
    if (
      pathname === "/dashboard" &&
      token.role === "ADMIN"
    ) {
      return NextResponse.redirect(
        new URL("/dashboard/admin", request.url)
      );
    }

    // User biasa tidak boleh masuk dashboard admin
    if (
      pathname.startsWith("/dashboard/admin") &&
      token.role !== "ADMIN"
    ) {
      return NextResponse.redirect(
        new URL("/dashboard", request.url)
      );
    }
  }

  // ==========================================
  // 3. IZINKAN AKSES
  // ==========================================
  return NextResponse.next();
}

// ==========================================
// KONFIGURASI MIDDLEWARE
// ==========================================
export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|static|.*\\..*).*)",
  ],
};
