/**
 * YouTube Video Downloader - Express Server
 * Uses yt-dlp (Python CLI tool) via child_process.execFile for safe execution.
 * Provides /formats and /download endpoints.
 *
 * Prerequisites: Node.js, Python 3, yt-dlp, FFmpeg
 */

const express = require("express");
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const http = require("http");

const app = express();
const PORT = process.env.PORT || 3000;

// Temporary download directory
const TEMP_DIR = path.join(__dirname, "temp_downloads");
if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// Serve static frontend files
app.use(express.static(path.join(__dirname, "public")));

// Parse JSON request bodies
app.use(express.json());

/**
 * Check if a command exists in PATH
 * @param {string} cmd - Command name to check
 * @returns {Promise<string|null>} - Full path to command or null
 */
function findCommand(cmd) {
  return new Promise((resolve) => {
    // Try common yt-dlp binary names
    const candidates =
      cmd === "yt-dlp"
        ? ["yt-dlp", "yt-dlp.exe", "yt_dlp"]
        : [cmd];

    let checked = 0;
    for (const candidate of candidates) {
      execFile(
        process.platform === "win32" ? "where" : "which",
        [candidate],
        (err, stdout) => {
          checked++;
          if (!err && stdout.trim()) {
            resolve(stdout.trim().split("\n")[0]);
            return;
          }
          if (checked >= candidates.length) {
            resolve(null);
          }
        }
      );
    }
  });
}

/**
 * Get path to yt-dlp binary
 * @returns {Promise<string|null>}
 */
async function getYtDlpPath() {
  // First check if yt-dlp is in PATH
  const fromPath = await findCommand("yt-dlp");
  if (fromPath) return fromPath;

  // Check common installation locations
  const commonPaths = [
    path.join(__dirname, "yt-dlp"),
    path.join(__dirname, "yt-dlp.exe"),
    path.join(
      require("os").homedir(),
      ".local",
      "bin",
      "yt-dlp"
    ),
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
    path.join(
      require("os").homedir(),
      "AppData",
      "Local",
      "Programs",
      "yt-dlp",
      "yt-dlp.exe"
    ),
  ];

  for (const p of commonPaths) {
    if (fs.existsSync(p)) return p;
  }

  return null;
}

/**
 * Get path to FFmpeg binary
 * @returns {Promise<string|null>}
 */
async function getFfmpegPath() {
  const fromPath = await findCommand("ffmpeg");
  if (fromPath) return fromPath;

  const commonPaths = [
    "/usr/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    path.join(
      require("os").homedir(),
      "AppData",
      "Local",
      "Programs",
      "ffmpeg",
      "bin",
      "ffmpeg.exe"
    ),
    "C:\\ffmpeg\\bin\\ffmpeg.exe",
  ];

  for (const p of commonPaths) {
    if (fs.existsSync(p)) return p;
  }

  return null;
}

// Cache for binary paths
let ytDlpPath = null;
let ffmpegPath = null;
let ffmpegAvailable = false;

/**
 * Initialize binary paths
 */
async function initializeBinaries() {
  ytDlpPath = await getYtDlpPath();
  ffmpegPath = await getFfmpegPath();
  ffmpegAvailable = !!ffmpegPath;

  console.log("============================================");
  console.log("  YouTube Video Downloader Server");
  console.log("============================================");
  if (ytDlpPath) {
    console.log(`  yt-dlp:  ${ytDlpPath}`);
  } else {
    console.log("  yt-dlp:  NOT FOUND - Install from https://github.com/yt-dlp/yt-dlp#installation");
  }
  if (ffmpegPath) {
    console.log(`  FFmpeg:  ${ffmpegPath}`);
  } else {
    console.log("  FFmpeg:  NOT FOUND - Install from https://ffmpeg.org/download.html");
    console.log("           (Required for merging best video+audio into MP4/MKV)");
  }
  console.log(`  Server:  http://localhost:${PORT}`);
  console.log("============================================\n");
}

/**
 * Clean up old temp files (files older than 1 hour)
 */
function cleanupTempFiles() {
  try {
    const files = fs.readdirSync(TEMP_DIR);
    const now = Date.now();
    for (const file of files) {
      const filePath = path.join(TEMP_DIR, file);
      const stats = fs.statSync(filePath);
      // Delete files older than 1 hour
      if (now - stats.mtimeMs > 3600000) {
        fs.unlinkSync(filePath);
      }
    }
  } catch (err) {
    // Silently ignore cleanup errors
  }
}

// Run cleanup every 10 minutes
setInterval(cleanupTempFiles, 600000);

// ============================================================
// API ROUTES
// ============================================================

/**
 * GET /api/check-deps
 * Check if required dependencies are installed
 */
app.get("/api/check-deps", (req, res) => {
  res.json({
    ytDlp: !!ytDlpPath,
    ytDlpPath: ytDlpPath,
    ffmpeg: ffmpegAvailable,
    ffmpegPath: ffmpegPath,
  });
});

/**
 * POST /api/formats
 * Fetch available formats for a YouTube URL
 * Body: { url: string }
 */
app.post("/api/formats", async (req, res) => {
  // Check yt-dlp is available
  if (!ytDlpPath) {
    return res.status(500).json({
      error: "yt-dlp is not installed or not found in PATH.",
      details:
        "Install yt-dlp: https://github.com/yt-dlp/yt-dlp#installation",
      code: "YTDLP_NOT_FOUND",
    });
  }

  const { url } = req.body;

  // Validate URL
  if (!url || typeof url !== "string") {
    return res.status(400).json({
      error: "Please provide a YouTube URL.",
      code: "MISSING_URL",
    });
  }

  // Basic YouTube URL validation
  const youtubeRegex =
    /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)/;
  if (!youtubeRegex.test(url)) {
    return res.status(400).json({
      error: "Invalid YouTube URL. Please enter a valid YouTube video link.",
      code: "INVALID_URL",
    });
  }

  // Run yt-dlp to get JSON metadata
  execFile(
    ytDlpPath,
    [
      "-J", // Output JSON info
      "--no-warnings",
      "--skip-download",
      "--no-playlist", // Single video only
      url,
    ],
    { timeout: 30000, maxBuffer: 50 * 1024 * 1024 }, // 30s timeout, 50MB buffer
    (error, stdout, stderr) => {
      if (error) {
        // Parse common yt-dlp error messages
        const errMsg = stderr || error.message || "";

        if (errMsg.includes("Video unavailable")) {
          return res.status(404).json({
            error: "Video not found. It may have been removed or set to private.",
            code: "VIDEO_UNAVAILABLE",
          });
        }
        if (errMsg.includes("age-restricted")) {
          return res.status(403).json({
            error:
              "This video is age-restricted and cannot be downloaded.",
            code: "AGE_RESTRICTED",
          });
        }
        if (errMsg.includes("geo-blocked") || errMsg.includes("not available")) {
          return res.status(403).json({
            error:
              "This video is not available in your region (geo-blocked).",
            code: "GEO_BLOCKED",
          });
        }
        if (errMsg.includes("Private video")) {
          return res.status(403).json({
            error: "This is a private video and cannot be accessed.",
            code: "PRIVATE_VIDEO",
          });
        }
        if (errMsg.includes("Sign in")) {
          return res.status(403).json({
            error:
              "This video requires login. Only publicly accessible videos are supported.",
            code: "SIGNIN_REQUIRED",
          });
        }
        if (errMsg.includes("Unsupported URL")) {
          return res.status(400).json({
            error: "Unsupported URL. Please provide a valid YouTube video link.",
            code: "UNSUPPORTED_URL",
          });
        }

        return res.status(500).json({
          error: "Failed to fetch video formats. Please try again.",
          details: errMsg,
          code: "FETCH_ERROR",
        });
      }

      try {
        const data = JSON.parse(stdout);

        if (!data.formats || data.formats.length === 0) {
          return res.status(404).json({
            error: "No download formats available for this video.",
            code: "NO_FORMATS",
          });
        }

        // Extract video info
        const videoInfo = {
          title: data.title || "Unknown Title",
          uploader: data.uploader || "Unknown Uploader",
          duration: data.duration || 0,
          thumbnail: data.thumbnail || "",
          webpage_url: data.webpage_url || url,
          description: (data.description || "").substring(0, 500),
        };

        // Process and filter formats into clean, categorized list
        const formats = data.formats
          .map((fmt) => {
            const isAudioOnly =
              !fmt.vcodec || fmt.vcodec === "none" || fmt.resolution === "audio only";
            const isVideoOnly =
              !fmt.acodec || fmt.acodec === "none";
            const hasBoth = !isAudioOnly && !isVideoOnly;

            // Determine file extension
            let ext = fmt.ext || "unknown";
            if (ext === "unknown" && fmt.url) {
              // Try to guess from URL or format note
              if (fmt.format_note?.includes("webm")) ext = "webm";
              else if (fmt.format_note?.includes("mp4")) ext = "mp4";
              else if (fmt.audio_ext) ext = fmt.audio_ext;
            }

            // Format filesize nicely
            let filesizeStr = "Unknown";
            const filesize =
              fmt.filesize || fmt.filesize_approx || 0;
            if (filesize > 0) {
              if (filesize > 1024 * 1024 * 1024) {
                filesizeStr = (filesize / (1024 * 1024 * 1024)).toFixed(2) + " GB";
              } else if (filesize > 1024 * 1024) {
                filesizeStr = (filesize / (1024 * 1024)).toFixed(1) + " MB";
              } else {
                filesizeStr = (filesize / 1024).toFixed(1) + " KB";
              }
            }

            // Build quality label
            let qualityLabel = "";
            if (isAudioOnly) {
              qualityLabel = `Audio ${fmt.abr || "?"}kbps`;
            } else {
              qualityLabel = `${fmt.resolution || "?"}`;
              if (fmt.fps && fmt.fps > 30) {
                qualityLabel += ` ${fmt.fps}fps`;
              }
            }

            // Format note for display
            const formatNote = fmt.format_note || "";
            const codecInfo = fmt.vcodec
              ? fmt.vcodec.split(".")[0]
              : "";
            const audioCodec = fmt.acodec
              ? fmt.acodec.split(".")[0]
              : "";

            return {
              format_id: fmt.format_id,
              qualityLabel,
              resolution: fmt.resolution || "audio only",
              fps: fmt.fps || null,
              ext,
              vcodec: fmt.vcodec || "none",
              acodec: fmt.acodec || "none",
              codec_info: codecInfo,
              audio_codec: audioCodec,
              filesize: filesizeStr,
              filesize_bytes: filesize,
              abr: fmt.abr || null,
              vbr: fmt.vbr || null,
              asr: fmt.asr || null,
              audio_channels: fmt.audio_channels || null,
              isAudioOnly,
              isVideoOnly,
              hasBoth,
              format_note: formatNote,
              // For sorting
              height: fmt.height || 0,
              width: fmt.width || 0,
            };
          })
          // Sort: video formats by resolution descending, audio formats by bitrate descending
          .sort((a, b) => {
            if (a.isAudioOnly && !b.isAudioOnly) return 1;
            if (!a.isAudioOnly && b.isAudioOnly) return -1;
            if (a.isAudioOnly && b.isAudioOnly) {
              return (b.abr || 0) - (a.abr || 0);
            }
            return (b.height || 0) - (a.height || 0);
          });

        // Filter out duplicates (same resolution + fps + ext), keeping highest quality
        const seen = new Set();
        const uniqueFormats = formats.filter((fmt) => {
          const key = `${fmt.resolution}-${fmt.fps}-${fmt.ext}-${fmt.isAudioOnly}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        // Categorize formats
        const categories = {
          video_audio: uniqueFormats.filter((f) => f.hasBoth),
          video_only: uniqueFormats.filter((f) => f.isVideoOnly),
          audio_only: uniqueFormats.filter((f) => f.isAudioOnly),
        };

        // Build format options for the dropdown
        const formatOptions = uniqueFormats.map((fmt) => {
          let label = "";
          if (fmt.isAudioOnly) {
            label = `${fmt.qualityLabel} (${fmt.ext.toUpperCase()})`;
            if (fmt.filesize !== "Unknown") label += ` - ${fmt.filesize}`;
          } else {
            label = `${fmt.qualityLabel} ${fmt.ext.toUpperCase()}`;
            if (fmt.codec_info) label += ` [${fmt.codec_info}]`;
            if (fmt.filesize !== "Unknown") label += ` - ${fmt.filesize}`;
            if (fmt.isVideoOnly) label += " (video only)";
            if (fmt.hasBoth) label += " (+audio)";
          }
          return {
            ...fmt,
            label,
          };
        });

        return res.json({
          success: true,
          videoInfo,
          formats: formatOptions,
          categories,
          ffmpegAvailable,
        });
      } catch (parseErr) {
        return res.status(500).json({
          error: "Failed to parse video metadata. Please try again.",
          code: "PARSE_ERROR",
        });
      }
    }
  );
});

/**
 * GET /api/download
 * Download a video with the selected format
 * Query params: url, format_id
 */
app.get("/api/download", async (req, res) => {
  // Check yt-dlp is available
  if (!ytDlpPath) {
    return res.status(500).json({
      error: "yt-dlp is not installed or not found in PATH.",
      code: "YTDLP_NOT_FOUND",
    });
  }

  const { url, format_id } = req.query;

  // Validate params
  if (!url || !format_id) {
    return res.status(400).json({
      error: "Missing URL or format_id parameter.",
      code: "MISSING_PARAMS",
    });
  }

  // Validate URL
  const youtubeRegex =
    /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)/;
  if (!youtubeRegex.test(url)) {
    return res.status(400).json({
      error: "Invalid YouTube URL.",
      code: "INVALID_URL",
    });
  }

  // Generate safe filename
  const safeId = Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
  const tempFilePath = path.join(TEMP_DIR, `download_${safeId}.tmp`);

  // Build yt-dlp arguments
  const args = [
    "-f", format_id.toString(),
    "--no-warnings",
    "--no-playlist",
    "--newline", // Progress output
    "-o", tempFilePath,
  ];

  // Add FFmpeg location if available (for merging)
  if (ffmpegPath) {
    args.push("--ffmpeg-location", ffmpegPath);
    // Force merge to mp4 for best compatibility
    args.push("--merge-output-format", "mp4");
  }

  args.push(url);

  console.log(`[DOWNLOAD] Starting download: format=${format_id}`);
  console.log(`[DOWNLOAD] Command: yt-dlp ${args.join(" ")}`);

  // Execute yt-dlp
  const child = execFile(ytDlpPath, args, {
    timeout: 300000, // 5 minute timeout for large files
    maxBuffer: 10 * 1024 * 1024,
  });

  let fileTitle = "video";
  let downloadError = null;

  // Collect progress from stderr (yt-dlp outputs progress there)
  child.stderr?.on("data", (data) => {
    // Progress info goes to stderr
    const line = data.toString();
    const progressMatch = line.match(/(\d+\.?\d*)%/);
    if (progressMatch) {
      // Progress could be streamed via SSE in future version
    }
  });

  child.stdout?.on("data", (data) => {
    const line = data.toString();
    // Try to extract title from output
    const titleMatch = line.match(/\[download\] Destination: (.+)/);
    if (titleMatch) {
      fileTitle = path.basename(titleMatch[1]).replace(/\.[^.]+$/, "");
    }
  });

  child.on("error", (err) => {
    downloadError = err;
    console.error("[DOWNLOAD] Error:", err.message);
  });

  child.on("close", (code) => {
    if (code !== 0 || downloadError) {
      // Clean up temp file
      try {
        if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      } catch (e) {
        /* ignore */
      }

      const errMsg = downloadError?.message || "";
      if (errMsg.includes("Video unavailable")) {
        return res.status(404).json({ error: "Video not found.", code: "VIDEO_UNAVAILABLE" });
      }
      if (errMsg.includes("age-restricted")) {
        return res.status(403).json({ error: "Age-restricted video.", code: "AGE_RESTRICTED" });
      }

      return res.status(500).json({
        error: "Download failed. The format may require FFmpeg which is not installed.",
        details: errMsg,
        code: "DOWNLOAD_ERROR",
      });
    }

    // Find the actual downloaded file (yt-dlp may have changed extension)
    let actualFile = tempFilePath;
    if (!fs.existsSync(actualFile)) {
      // Check for files with similar name
      const files = fs.readdirSync(TEMP_DIR);
      const matchingFile = files.find((f) => f.startsWith(`download_${safeId}`));
      if (matchingFile) {
        actualFile = path.join(TEMP_DIR, matchingFile);
      } else {
        return res.status(500).json({ error: "Downloaded file not found.", code: "FILE_NOT_FOUND" });
      }
    }

    // Get file stats
    const stats = fs.statSync(actualFile);
    const ext = path.extname(actualFile) || ".mp4";

    // Sanitize title for filename
    const safeTitle = fileTitle
      .replace(/[^a-zA-Z0-9\s\-_]/g, "")
      .replace(/\s+/g, "_")
      .substring(0, 80) || "video";
    const downloadName = `${safeTitle}${ext}`;

    console.log(`[DOWNLOAD] Complete: ${downloadName} (${(stats.size / 1024 / 1024).toFixed(1)} MB)`);

    // Stream file to client with attachment header
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${downloadName}"`
    );
    res.setHeader("Content-Length", stats.size);

    const fileStream = fs.createReadStream(actualFile);
    fileStream.pipe(res);

    // Clean up after sending
    fileStream.on("close", () => {
      try {
        fs.unlinkSync(actualFile);
        console.log(`[DOWNLOAD] Cleaned up temp file`);
      } catch (e) {
        /* ignore cleanup errors */
      }
    });

    // Handle client disconnect
    req.on("close", () => {
      fileStream.destroy();
      try {
        if (fs.existsSync(actualFile)) fs.unlinkSync(actualFile);
      } catch (e) {
        /* ignore */
      }
    });
  });
});

// ============================================================
// START SERVER
// ============================================================

async function start() {
  await initializeBinaries();

  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Open your browser and navigate to the URL above.\n`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
