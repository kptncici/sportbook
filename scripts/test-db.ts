import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  try {
    const fields = await prisma.field.findMany({
      take: 5,
    });

    console.log("Koneksi database berhasil!");
    console.log("Jumlah data lapangan:", fields.length);
    console.log(fields);
  } catch (error) {
    console.error("Koneksi database gagal:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();