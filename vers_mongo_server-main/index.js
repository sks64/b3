const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");
const fs = require("fs");

dotenv.config();
require("./configs/databaseConnection");

const app = express();

/**
 * Ensure upload directories exist on startup
 * (prevents ENOENT errors when multer writes files)
 */
const ensureUploadDirs = () => {
  const base = path.resolve(process.cwd(), "public");
  const dirs = [
    path.join(base, "readableExcelFile"),
    path.join(base, "writeableExcelFile"),
    path.join(base, "kycFile"), // keep if you use kyc uploads
  ];
  for (const d of dirs) {
    try {
      if (!fs.existsSync(d)) {
        fs.mkdirSync(d, { recursive: true });
        console.log("Created upload dir:", d);
      }
    } catch (e) {
      console.error("Failed to create upload dir", d, e);
    }
  }
};

// call it once before routes/middlewares
ensureUploadDirs();

app.use(
  cors({
    origin: [
      "https://car.vkrepo.in",
      "http://localhost:3000",
      "http://localhost:3001",
    ],
  })
);

app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());
// expose public folder at /api
app.use("/api", express.static(path.join(__dirname, "/public")));

app.use(`/api/v1/auth`, require("./src/v1/routes/auth.routes"));
app.use(`/api/v1/user`, require("./src/v1/routes/user.routes"));
app.use(`/api/v1/head-office`, require("./src/v1/routes/head.office.routes"));
app.use(`/api/v1/branch`, require("./src/v1/routes/branch.routes"));
app.use(`/api/v1/vehicle`, require("./src/v1/routes/vehicle.routes"));
app.use(`/api/v1/header`, require("./src/v1/routes/file.header.routes"));
app.use(`/api/v1/file/info`, require("./src/v1/routes/fileInfo.routes"));
app.use(`/api/v1/details`, require("./src/v1/routes/details.routes"));
app.use(`/api/v1/plan`, require("./src/v1/routes/user.plan.routes"));
app.use(`/api/v1/otp`, require("./src/v1/routes/otp.routes"));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  const message = err.message || "Something went wrong!";
  return res.status(status).json({
    success: false,
    status: status,
    message: message,
  });
});

const port = process.env.PORT || 5000;
app.listen(port, () => {
  console.log(`Hello world app listening on port ${port}!`);
});
