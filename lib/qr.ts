
import QrScanner from "qr-scanner";

// Gunakan worker dari folder public
if (typeof window !== "undefined") {
  QrScanner.WORKER_PATH = "/qr-scanner-worker.min.js";
}

export default QrScanner;
