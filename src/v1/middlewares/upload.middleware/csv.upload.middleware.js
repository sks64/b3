const multer = require("multer");
const fs = require("fs");
const path = require("path");

const uploadPath = path.join(process.cwd(), "public", "readableExcelFile");

if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadPath),

  filename: (req, file, cb) => {
    const safe = file.originalname
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_.-]/g, "");
    cb(null, `${Date.now()}-${safe}`);
  },
});

const csvUpload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB
  fileFilter: (req, file, cb) => {
    const allowed = [".csv", ".xlsx"];
    const ext = path.extname(file.originalname).toLowerCase();

    if (!allowed.includes(ext)) {
      return cb(new Error("Only CSV or XLSX files allowed"));
    }
    cb(null, true);
  },
});

module.exports = csvUpload;
