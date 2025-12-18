const responseError = require("../../../../errors/responseError");
const checkObjectId = require("../../utils/checkObjectId");
const CSVToJSON = require("csvtojson");
const XLSX = require("xlsx");
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const keyOfDocuments = require("./constants/keyOfDocuments");
const Branch = require("../../../../models/branch.model");
const Vehicle = require("../../../../models/vehicle.model");

/**
 * Extract last 4 digits from a string
 */
const getLastFourChar = (value = "") => {
  if (!value) return 0;
  const digits = value.match(/\d+/g)?.join("");
  if (!digits) return 0;
  return parseInt(digits.slice(-4)) || 0;
};

/**
 * Build vehicle document from row
 */
const buildVehicleDoc = (row, branchId, date) => {
  const doc = {
    branch_id: new mongoose.Types.ObjectId(branchId),
    is_released: false,
    createdAt: date,
    updatedAt: date,
    __v: 0,
  };

  for (const key of keyOfDocuments) {
    if (!row[key]) continue;

    if (key === "rc_no" || key === "chassis_no") {
      const clean = row[key].toString().trim().replace(/[^a-zA-Z0-9]/g, "");
      doc[key] = clean;

      if (key === "rc_no") {
        doc.last_four_digit_rc = getLastFourChar(clean);
      } else {
        doc.last_four_digit_chassis = getLastFourChar(clean);
      }
    } else {
      doc[key] = row[key];
    }
  }

  return doc;
};

/**
 * BULK VEHICLE UPLOAD (CSV + XLSX)
 */
const newBulkVehicleRegistration = async (req, res, next) => {
  try {
    if (!req.file) {
      return next(responseError(406, "File not uploaded"));
    }

    const { branchId } = req.body;
    if (!checkObjectId(branchId)) {
      return next(responseError(406, "Invalid branch Id"));
    }

    const filePath = req.file.path;
    const ext = path.extname(req.file.originalname).toLowerCase();
    const uploadDate = new Date();

    if (!fs.existsSync(filePath)) {
      return next(responseError(500, "Uploaded file not found on server"));
    }

    const BATCH_SIZE = 1000;
    let batch = [];
    let totalInserted = 0;

    const flushBatch = async () => {
      if (batch.length === 0) return;
      const inserted = await Vehicle.insertMany(batch, { ordered: false });
      totalInserted += inserted.length;
      batch = [];
    };

    // ================= CSV =================
    if (ext === ".csv") {
      const csvStream = fs.createReadStream(filePath).pipe(CSVToJSON());

      for await (const row of csvStream) {
        try {
          const doc = buildVehicleDoc(row, branchId, uploadDate);
          batch.push(doc);

          if (batch.length >= BATCH_SIZE) {
            await flushBatch();
          }
        } catch (e) {
          console.error("CSV row skipped:", e);
        }
      }
      await flushBatch();
    }

    // ================= XLSX =================
    else if (ext === ".xlsx") {
      const workbook = XLSX.readFile(filePath, { cellDates: true });
      const sheetName = workbook.SheetNames[0];

      const rows = XLSX.utils.sheet_to_json(
        workbook.Sheets[sheetName],
        { defval: "" }
      );

      for (const row of rows) {
        try {
          const doc = buildVehicleDoc(row, branchId, uploadDate);
          batch.push(doc);

          if (batch.length >= BATCH_SIZE) {
            await flushBatch();
          }
        } catch (e) {
          console.error("XLSX row skipped:", e);
        }
      }
      await flushBatch();
    }

    // ================= INVALID FILE =================
    else {
      return next(responseError(400, "Only CSV or XLSX files are supported"));
    }

    // Update branch record count
    await Branch.findByIdAndUpdate(branchId, {
      records: totalInserted,
    });

    // Cleanup uploaded file
    try {
      fs.unlinkSync(filePath);
    } catch (e) {}

    return res.status(200).json({
      message: "Bulk upload successful",
      inserted: totalInserted,
      fileType: ext,
    });
  } catch (err) {
    console.error("Bulk upload error:", err);
    return next(responseError(500, "Bulk upload failed"));
  }
};

module.exports = { newBulkVehicleRegistration };
