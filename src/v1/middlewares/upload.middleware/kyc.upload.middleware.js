const multer = require("multer");
const fs = require("fs");
const path = require("path");

// KYC upload directory
const uploadPath = path.join(process.cwd(), "public", "kycFile");

// Ensure directory exists once
if (!fs.existsSync(uploadPath)) {
  fs.mkdirSync(uploadPath, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadPath);
  },

  filename: (req, file, cb) => {
    const safeName = file.originalname
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_.-]/g, "");

    cb(null, `${Date.now()}-${safeName}`);
  },
});

// 🔥 OPTIMISED CONFIG
const kycUpload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // ✅ 25MB (safe for KYC)
  },
  fileFilter: (req, file, cb) => {
    const allowed = [
      "image/jpeg",
      "image/png",
      "image/jpg",
      "application/pdf",
    ];

    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG or PDF files are allowed"));
    }
    cb(null, true);
  },
});

module.exports = kycUpload;
