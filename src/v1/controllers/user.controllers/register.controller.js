// src/v1/controllers/user.controllers/register.controller.js
const responseError = require("../../../../errors/responseError");
const User = require("../../../../models/user.model");
const fs = require("fs");
const path = require("path");

/**
 * Helper: safe unlink (delete) a file if exists
 */
const safeUnlink = (p) => {
  try {
    if (!p) return;
    // normalize windows/backslash paths
    const normalized = p.replace(/\\/g, "/");
    if (fs.existsSync(normalized)) {
      fs.unlinkSync(normalized);
    }
  } catch (e) {
    console.warn("safeUnlink failed:", p, e);
  }
};

/**
 * Create a new user (basic)
 */
const newUserRegistration = async (req, res, next) => {
  try {
    const { name, mobile, address, role = "USER", device_id } = req.body;
    const value = {
      name,
      mobile,
      address,
      status: "PENDING",
      role,
      deviceId: device_id,
    };
    const newUser = await User.create(value);
    if (!newUser) {
      return next(responseError(406, "User not created"));
    }
    // newUser.save() not needed because create already saves, but keep for safety
    // await newUser.save();
    req.user = newUser;
    return next();
  } catch (error) {
    console.error("newUserRegistration error:", error);
    return res
      .status(500)
      .json({ message: "Internal Server Error", error: String(error) });
  }
};

/**
 * Register device id for user (update)
 */
const newUserDeviceRegistration = async (req, res, next) => {
  try {
    const { device_id, mobile } = req.body;
    if (!mobile) {
      return next(responseError(406, "Mobile number required"));
    }
    const value = {
      requestDeviceId: device_id,
    };
    const newUser = await User.findOneAndUpdate({ mobile }, value, {
      new: true,
    });
    if (!newUser) {
      return next(responseError(406, "Something went wrong"));
    }
    return res.status(200).json({
      message: "User device successfully registered",
    });
  } catch (error) {
    console.error("newUserDeviceRegistration error:", error);
    return next(responseError(500, "Internal server error"));
  }
};

/**
 * Save KYC data fields (paths or values) to user document
 */
const newUserKycRegistration = async (req, res, next) => {
  try {
    const { aadharFront, aadharBack, panCard, id, draCertificate } = req.body;
    if (!id) return next(responseError(406, "User id is required"));

    const value = {
      aadharFront: aadharFront ? aadharFront : null,
      aadharBack: aadharBack ? aadharBack : null,
      panCard: panCard ? panCard : null,
      draCertificate: draCertificate ? draCertificate : null,
    };
    await User.findByIdAndUpdate(id, value, { new: true });
    return res.status(200).json({ message: "User KYC successfully created" });
  } catch (error) {
    console.error("newUserKycRegistration error:", error);
    return next(responseError(500, "Internal server error"));
  }
};

/**
 * Upload KYC image and return public URL + optionally save to user doc
 *
 * Expects multer to save file under public/kycFile (or similar) and that
 * index.js serves /public at /api route (app.use('/api', express.static(...)))
 *
 * Response returns:
 * {
 *   message: "File successfully uploaded",
 *   data: { serverPath, publicUrl }
 * }
 */
const newUserKycImageRegistration = async (req, res, next) => {
  try {
    if (!req.file) {
      return next(responseError(406, "File not uploaded"));
    }

    // normalize file system path (Windows safe)
    const fileSystemPath = req.file.path.replace(/\\/g, "/");

    // Build public URL path using '/public/' segment -> '/api/<rest>'
    let publicUrlPath;
    const publicSegment = "/public/";
    const idx = fileSystemPath.indexOf(publicSegment);
    if (idx !== -1) {
      publicUrlPath = "/api/" + fileSystemPath.substring(idx + publicSegment.length);
    } else {
      // fallback: if file path is relative to project root and starts with 'public/'
      if (fileSystemPath.startsWith("public/")) {
        publicUrlPath = "/api/" + fileSystemPath.substring("public/".length);
      } else if (fileSystemPath.startsWith("/")) {
        publicUrlPath = "/api" + fileSystemPath;
      } else {
        publicUrlPath = "/api/" + fileSystemPath;
      }
    }

    // Optionally save path to user document if id provided in body
    const { id } = req.body;
    if (id) {
      try {
        // You can change field name as needed (here using kycImagePath)
        await User.findByIdAndUpdate(id, { $set: { kycImagePath: req.file.path } });
      } catch (e) {
        console.warn("Warning: failed to save user KYC path", e);
        // Don't block the response if DB update fails
      }
    }

    return res.status(200).json({
      message: "File successfully uploaded",
      data: {
        serverPath: req.file.path,
        publicUrl: publicUrlPath,
      },
    });
  } catch (error) {
    console.error("newUserKycImageRegistration error:", error);
    return next(responseError(500, "Internal server error"));
  }
};

module.exports = {
  newUserRegistration,
  newUserDeviceRegistration,
  newUserKycRegistration,
  newUserKycImageRegistration,
};
