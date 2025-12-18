const responseError = require("../../../../errors/responseError");
const Vehicle = require("../../../../models/vehicle.model");
const checkObjectId = require("../../utils/checkObjectId");
const mongoose = require("mongoose");
const { Transform } = require("json2csv");
const { pipeline } = require("stream");

// =======================
// GET VEHICLES BY ADMIN ON SEARCH
// =======================
const getVehiclesByAdminOnSearch = async (req, res, next) => {
  try {
    const {
      pageIndex,
      pageSize,
      searchTerm,
      type = "rc_no",
      branchId,
    } = req.body;

    if (!["rc_no", "chassis_no"].includes(type)) {
      return next(responseError(406, "Invalid type"));
    }

    const page = parseInt(pageIndex, 10) || 1;
    const limit = parseInt(pageSize, 10) || 50;
    const skip = (page - 1) * limit;

    const trimmed = String(searchTerm || "").trim();
    if (!trimmed) {
      return res.status(200).json({ data: [] });
    }

    const num = Number(trimmed);
    const field = type === "rc_no" ? "rc_no" : "chassis_no";

    const orConditions = [];

    if (!Number.isNaN(num)) {
      orConditions.push({
        [type === "rc_no" ? "last_four_digit_rc" : "last_four_digit_chassis"]:
          num,
      });
    }

    orConditions.push({
      [field]: { $regex: `${trimmed}$`, $options: "i" },
    });

    const matchQuery = { $or: orConditions };

    if (branchId && checkObjectId(branchId)) {
      matchQuery.branch_id = new mongoose.Types.ObjectId(branchId);
    }

    const vehicles = await Vehicle.aggregate([
      { $match: matchQuery },
      { $sort: { [field]: 1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $project: {
          _id: 1,
          rc_no: 1,
          chassis_no: 1,
          mek_and_model: 1,
        },
      },
    ]).collation({ locale: "hi", strength: 1 });

    return res.status(200).json({ data: vehicles });
  } catch (error) {
    console.error("❌ getVehiclesByAdminOnSearch ERROR:", error);
    return next(responseError(500, "Internal server error"));
  }
};

// =======================
// GET VEHICLES BY USER ON SEARCH
// =======================
const getVehiclesByUserOnSearch = async (req, res, next) => {
  try {
    const { query = "", type = "rc_no", pageIndex, pageSize } = req.body;

    if (!["rc_no", "chassis_no"].includes(type)) {
      return next(responseError(406, "Invalid type"));
    }

    const page = parseInt(pageIndex, 10) || 1;
    const limit = parseInt(pageSize, 10) || 10;
    const skip = (page - 1) * limit;

    const trimmed = String(query || "").trim();
    if (!trimmed) {
      return res.status(200).json({ data: [] });
    }

    const num = Number(trimmed);
    const field = type === "rc_no" ? "rc_no" : "chassis_no";

    const orConditions = [];

    if (!Number.isNaN(num)) {
      orConditions.push({
        [type === "rc_no" ? "last_four_digit_rc" : "last_four_digit_chassis"]:
          num,
      });
    }

    orConditions.push({
      [field]: { $regex: `${trimmed}$`, $options: "i" },
    });

    const vehicles = await Vehicle.aggregate([
      { $match: { $or: orConditions } },
      { $sort: { [field]: 1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $project: {
          _id: 1,
          rc_no: 1,
          chassis_no: 1,
          mek_and_model: 1,
        },
      },
    ]).collation({ locale: "hi", strength: 1 });

    return res.status(200).json({ data: vehicles });
  } catch (error) {
    console.error("❌ getVehiclesByUserOnSearch ERROR:", error);
    return next(responseError(500, "Internal server error"));
  }
};

// =======================
// GET DUPLICATE RECORDS
// =======================
const getDuplicateRecordsByRcNumberOrChassisNo = async (req, res, next) => {
  try {
    const { type = "rc_no", query = "" } = req.body;
    if (!query) {
      return res.status(200).json({ data: {} });
    }

    const response = await Vehicle.aggregate([
      { $match: { [type]: query } },
      {
        $group: {
          _id: `$${type}`,
          count: { $sum: 1 },
          vehicles: { $push: "$$ROOT" },
        },
      },
    ]);

    return res
      .status(200)
      .json({ data: response.length ? response[0] : {} });
  } catch (error) {
    console.error("❌ getDuplicateRecords ERROR:", error);
    return next(responseError(500, "Internal server error"));
  }
};

// =======================
// GET VEHICLE DETAILS BY USER
// =======================
const getVehicleDetailsByUserFromVehicleId = async (req, res, next) => {
  try {
    const { _id } = req.body;
    if (!checkObjectId(_id)) {
      return next(responseError(406, "Invalid ID"));
    }

    const vehicle = await Vehicle.findById(_id).lean();
    if (!vehicle) {
      return next(responseError(404, "Vehicle not found"));
    }

    req.vehicle = vehicle;
    return next();
  } catch (error) {
    console.error("❌ getVehicleDetailsByUserFromVehicleId ERROR:", error);
    return next(responseError(500, "Internal server error"));
  }
};

// =======================
// DOWNLOAD VEHICLES BY BRANCH ID (FIXED)
// =======================
const downloadVehicleByBranchId = async (req, res) => {
  try {
    const { branchId } = req.params;

    const fields = [
      "contract_no",
      "financer",
      "rc_no",
      "chassis_no",
      "engine_no",
      "mek_and_model",
      "area",
      "region",
      "branch",
      "customer_name",
      "od",
      "gv",
      "ses9",
      "ses17",
      "tbr",
      "poss",
      "bkt",
      "createdAt",
      "updatedAt",
    ];

    const json2csv = new Transform(
      { fields },
      { objectMode: true, encoding: "utf-8" }
    );

    const cursor = Vehicle.find({ branch_id: branchId }).cursor();

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="vehicles.csv"'
    );

    pipeline(cursor, json2csv, res, (err) => {
      if (err) {
        console.error("❌ CSV stream error:", err);
        if (!res.headersSent) {
          res.status(500).end("CSV download failed");
        }
      }
    });
  } catch (error) {
    console.error("❌ downloadVehicleByBranchId ERROR:", error);
    if (!res.headersSent) {
      res.status(500).json({ message: "Internal server error" });
    }
  }
};

module.exports = {
  getVehiclesByAdminOnSearch,
  getVehiclesByUserOnSearch,
  getDuplicateRecordsByRcNumberOrChassisNo,
  getVehicleDetailsByUserFromVehicleId,
  downloadVehicleByBranchId,
};
