// src/v1/controllers/vehicle.controllers/register.controller.js
const responseError = require("../../../../errors/responseError");
const checkObjectId = require("../../utils/checkObjectId");
const path = require("path");
const CSVToJSON = require("csvtojson");
const fs = require("fs");
const dayjs = require("dayjs");
const mongoose = require("mongoose");
const keyOfDocuments = require("./constants/keyOfDocuments");
const Branch = require("../../../../models/branch.model");
const Vehicle = require("../../../../models/vehicle.model"); // ensure path is correct

const getLastFourChar = (value = "") => {
  if (!value) return 0;
  const digits = value?.match(/\d+/g)?.join("");
  if (!digits) return 0;
  if (digits.length > 3) return parseInt(digits.substring(digits.length - 4));
  return parseInt(digits) || 0;
};

const processRow = (row, date, branch_id, writeStream) => {
  let newRow = {};
  // Store branch id as $oid shape for later conversion, consistent with existing logic
  newRow["branch_id"] = { $oid: new mongoose.Types.ObjectId(branch_id) };
  for (const key of keyOfDocuments) {
    if (row?.hasOwnProperty(key)) {
      if (!row[key]) {
        // skip empty values
      } else if (key === "rc_no" || key === "chassis_no") {
        newRow[key] = row[key]?.trim()?.replace(/[^a-zA-Z0-9]/g, "");
        if (key === "rc_no") {
          newRow["last_four_digit_rc"] = getLastFourChar(
            row[key]?.trim()?.replace(/[^a-zA-Z0-9]/g, ""),
            key
          );
        } else {
          newRow["last_four_digit_chassis"] = getLastFourChar(
            row[key]?.trim()?.replace(/[^a-zA-Z0-9]/g, ""),
            key
          );
        }
      } else newRow[key] = row[key];
    }
  }
  newRow["is_released"] = false;
  newRow["createdAt"] = { $date: dayjs(date).toISOString() };
  newRow["updatedAt"] = { $date: dayjs(date).toISOString() };
  newRow["__v"] = 0;
  writeStream.write(JSON.stringify(newRow) + "\n");
};

const ensureDirExists = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};

/**
 * Safely unlink a file if it exists (windows-safe)
 */
const safeUnlink = (p) => {
  try {
    if (!p) return;
    const normalized = p.replace(/\\/g, "/");
    if (fs.existsSync(normalized)) {
      fs.unlinkSync(normalized);
      console.log("Deleted file:", normalized);
    }
  } catch (e) {
    console.warn("safeUnlink failed for", p, e);
  }
};

/**
 * Insert JSON lines into MongoDB using insertMany in batches.
 * Cleans up writeable/readable files on success or failure.
 */
const insertFileDataInDataBase = async (writeablePath, req, res, next) => {
  let responseSent = false;
  try {
    console.log("Starting Node import for:", writeablePath);

    if (!fs.existsSync(writeablePath)) {
      console.error("writeable file does not exist:", writeablePath);
      // try to cleanup readable file if present
      safeUnlink(req?.file?.path);
      responseSent = true;
      return next(responseError(500, "Converted JSON not found"));
    }

    const rl = require("readline").createInterface({
      input: fs.createReadStream(writeablePath),
      crlfDelay: Infinity,
    });

    const batch = [];
    const BATCH_SIZE = 1000; // tune if memory is tight
    let totalInserted = 0;

    try {
      for await (const line of rl) {
        if (!line || !line.trim()) continue;
        let doc;
        try {
          doc = JSON.parse(line);
        } catch (parseErr) {
          console.error("Skipping invalid JSON line (parse error):", parseErr);
          continue;
        }

        // convert $oid and $date shapes into real types
        try {
          if (doc.branch_id && doc.branch_id.$oid) {
            doc.branch_id = new mongoose.Types.ObjectId(doc.branch_id.$oid);
          }
        } catch (oidErr) {
          console.error("Skipping line due to invalid ObjectId:", oidErr);
          continue;
        }

        try {
          if (doc.createdAt && doc.createdAt.$date) {
            doc.createdAt = new Date(doc.createdAt.$date);
          }
          if (doc.updatedAt && doc.updatedAt.$date) {
            doc.updatedAt = new Date(doc.updatedAt.$date);
          }
        } catch (dateErr) {
          console.error("Date conversion error for a doc, continuing:", dateErr);
        }

        batch.push(doc);

        if (batch.length >= BATCH_SIZE) {
          try {
            const inserted = await Vehicle.insertMany(batch, { ordered: false });
            totalInserted += (inserted && inserted.length) || 0;
          } catch (insErr) {
            console.error("insertMany error for a batch:", insErr);
            // continue processing remaining batches
          }
          batch.length = 0;
        }
      }

      // final batch insert
      if (batch.length > 0) {
        try {
          const inserted = await Vehicle.insertMany(batch, { ordered: false });
          totalInserted += (inserted && inserted.length) || 0;
        } catch (insErr) {
          console.error("insertMany final batch error:", insErr);
        }
      }
    } catch (streamErr) {
      console.error("Error while reading lines:", streamErr);
      // cleanup files on stream error
      safeUnlink(writeablePath);
      safeUnlink(req?.file?.path);
      if (!responseSent) {
        responseSent = true;
        return next(responseError(500, "Error while reading converted JSON"));
      } else return;
    } finally {
      try { rl.close(); } catch (e) {}
    }

    // best-effort: update branch records count
    try {
      if (totalInserted > 0 && req.body.branchId) {
        await Branch.findByIdAndUpdate(req.body.branchId, { records: totalInserted });
      }
    } catch (e) {
      console.error("Branch update error after import:", e);
    }

    // cleanup files on success
    try {
      safeUnlink(writeablePath);
      safeUnlink(req?.file?.path);
    } catch (e) {
      console.warn("Cleanup after import failed:", e);
    }

    if (!responseSent) {
      responseSent = true;
      console.log(`Import finished. Total inserted: ${totalInserted}`);
      return res.status(200).json({
        message: "Data successfully inserted",
        numDocumentsInserted: totalInserted,
      });
    }
  } catch (err) {
    console.error("Node import fatal error:", err);
    // ensure cleanup
    try {
      safeUnlink(writeablePath);
      safeUnlink(req?.file?.path);
    } catch (e) {
      console.warn("Cleanup in catch failed:", e);
    }
    if (!responseSent) {
      responseSent = true;
      return next(responseError(500, "Unsuccessfully inserted"));
    }
  }
};

const newBulkVehicleRegistration = async (req, res, next) => {
  try {
    console.log("=== newBulkVehicleRegistration HIT ===");
    console.log("req.file:", req.file && { path: req.file.path, filename: req.file.filename });
    console.log("cwd:", process.cwd());

    if (!req.file) {
      return next(responseError(406, "File not uploaded"));
    }
    const { branchId } = req.body;
    const uploadDate = Date.now();

    if (!checkObjectId(branchId)) {
      return next(responseError(406, "Invalid branch Id"));
    }

    // safe resolved paths
    const readablePath = path.resolve(req.file.path);
    const writeableDir = path.resolve(process.cwd(), "public", "writeableExcelFile");
    ensureDirExists(writeableDir);
    const writeablePath = path.join(
      writeableDir,
      path.basename(req.file.filename, ".csv") + ".json"
    );

    // Guard: readable file must exist
    if (!fs.existsSync(readablePath)) {
      console.error("Readable file not found:", readablePath);
      return next(responseError(500, `Uploaded file not found on server: ${readablePath}`));
    }

    // Create streams and add handlers
    const readStream = fs.createReadStream(readablePath);
    const writeStream = fs.createWriteStream(writeablePath, { flags: "w" });

    let parserErrored = false;
    let importStarted = false;
    let writeEndCalled = false;
    let errorSent = false;

    const sendErrorOnce = (errMsg) => {
      if (errorSent) return;
      errorSent = true;
      try { return next(responseError(500, errMsg)); } catch (e) { console.error(e); }
    };

    readStream.on("error", (err) => {
      console.error("Read stream error:", err);
      parserErrored = true;
      try { writeStream.close(); } catch (e) {}
      sendErrorOnce("Error reading uploaded CSV file");
    });

    writeStream.on("error", (err) => {
      console.error("Write stream error:", err);
      parserErrored = true;
      try { readStream.destroy(); } catch (e) {}
      sendErrorOnce("Error writing JSON file");
    });

    const CSVToJSONParser = CSVToJSON();

    CSVToJSONParser.on("error", (err) => {
      console.error("CSV parser error:", err);
      parserErrored = true;
      try { readStream.destroy(); writeStream.close(); } catch (e) {}
      sendErrorOnce("Error parsing CSV");
    });

    // data event: receive JSON strings (line by line)
    CSVToJSONParser.on("data", (data) => {
      try {
        processRow(JSON.parse(data.toString("utf-8")), uploadDate, branchId, writeStream);
      } catch (e) {
        console.error("processRow error:", e);
      }
    });

    // ---- safer finish handling: ensure writeStream finish -> then import exactly once ----
    // when writeStream fully flushed & closed, this 'finish' fires exactly once
    writeStream.once("finish", () => {
      if (importStarted) {
        console.log("Import already started, ignoring writeStream.finish.");
        return;
      }
      importStarted = true;
      console.log("Write stream finished (finish event), starting Node import for:", writeablePath);
      insertFileDataInDataBase(writeablePath, req, res, next);
    });

    // Ensure we only call end() once. If multiple finishHandler calls happen, this will protect.
    const finishHandler = () => {
      if (parserErrored) return;
      if (writeEndCalled) {
        console.log("writeStream.end already called, ignoring duplicate finishHandler.");
        return;
      }
      writeEndCalled = true;
      // close the write stream; 'finish' event will trigger import (once)
      writeStream.end();
    };

    CSVToJSONParser.once("done", finishHandler);
    CSVToJSONParser.once("end", finishHandler);
    // ------------------------------------------------------------------------------------

    // Start piping
    readStream.pipe(CSVToJSONParser);
  } catch (error) {
    console.error("newBulkVehicleRegistration catch error:", error);
    return next(responseError(500, "Internal server error"));
  }
};

module.exports = { newBulkVehicleRegistration };
