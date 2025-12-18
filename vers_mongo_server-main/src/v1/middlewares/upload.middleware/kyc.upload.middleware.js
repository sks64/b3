// src/v1/middlewares/upload.middleware/kyc.upload.middleware.js
const multer = require("multer");
const fs = require("fs");
const path = require("path");

// destination folder for KYC uploads
const uploadPath = path.join(process.cwd(), "public", "kycFile");

// ensure folder exists at require-time (helps on startup)
try {
  if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
} catch (e) {
  console.error("Failed to create kyc upload dir:", uploadPath, e);
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    try {
      if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
      cb(null, uploadPath);
    } catch (err) {
      cb(err);
    }
  },
  filename: function (req, file, cb) {
    // remove spaces and prefix timestamp
    cb(null, Date.now() + "-" + file.originalname.replace(/\s+/g, ""));
  },
});

// limit set to 10 MB (adjust if needed)
const kycUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

module.exports = kycUpload;
