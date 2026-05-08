HEAD
# youtube-downloader

# YouTube Video Downloader

A clean, dark-themed web application for downloading YouTube videos in various formats and qualities. Built with Node.js + Express on the backend and vanilla HTML/CSS/JS on the frontend. Uses **yt-dlp** (the actively maintained fork of youtube-dl) for maximum format support and quality.

**Theme:** Red & Black dark mode (#e50914, #111, #000)

---

## Prerequisites

Before running this app, you need the following installed on your system:

### 1. Node.js (v18 or higher)
Download and install from [https://nodejs.org](https://nodejs.org)

Verify installation:
```bash
node --version
npm --version
```

### 2. Python 3 (v3.8 or higher)
Download and install from [https://python.org](https://python.org)

Verify installation:
```bash
python3 --version   # macOS/Linux
python --version    # Windows
```

### 3. yt-dlp (REQUIRED - the core download engine)

**Option A: Via pip (recommended)**
```bash
pip3 install yt-dlp
```

**Option B: Manual binary download**
```bash
# macOS
brew install yt-dlp

# Linux (Ubuntu/Debian)
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp

# Windows
# Download yt-dlp.exe from https://github.com/yt-dlp/yt-dlp/releases and place it in this folder or add to PATH
```

Verify installation:
```bash
yt-dlp --version
```

### 4. FFmpeg (REQUIRED for merging video+audio)

FFmpeg is needed when downloading combined MP4/MKV formats. yt-dlp will automatically merge the best video and audio streams.

**macOS:**
```bash
brew install ffmpeg
```

**Linux (Ubuntu/Debian):**
```bash
sudo apt update && sudo apt install ffmpeg
```

**Windows:**
1. Download from [https://ffmpeg.org/download.html](https://ffmpeg.org/download.html)
2. Extract and add `bin/` folder to your system PATH
3. Or place `ffmpeg.exe` in this project folder

Verify installation:
```bash
ffmpeg -version
```

---

## Installation

### Step 1: Install npm dependencies

```bash
npm install
```

This installs **Express** (the only Node dependency).

### Step 2: Verify yt-dlp is accessible

```bash
yt-dlp --version
```

If you get "command not found", make sure yt-dlp is in your system PATH, or copy the `yt-dlp` (or `yt-dlp.exe`) binary into this project folder.

### Step 3: Verify FFmpeg is accessible (optional but recommended)

```bash
ffmpeg -version
```

If FFmpeg is missing, the app will still work for pre-merged formats but cannot merge separate video+audio streams into a single file.

---

## Running the Server

### Start the application:

```bash
npm start
```

You should see output like:
```
============================================
  YouTube Video Downloader Server
============================================
  yt-dlp:  /usr/local/bin/yt-dlp
  FFmpeg:  /usr/bin/ffmpeg
  Server:  http://localhost:3000
============================================

Server running at http://localhost:3000
Open your browser and navigate to the URL above.
```

### Access the web app:

Open your browser and go to:

```
http://localhost:3000
```

The port can be changed via environment variable:
```bash
PORT=8080 npm start
```

---

## How It Works

### 1. Paste a YouTube URL

Enter any YouTube video URL in the input field. Examples:
- `https://www.youtube.com/watch?v=VIDEO_ID`
- `https://youtu.be/VIDEO_ID`

### 2. Fetch Formats

Click **"Fetch Formats"**. The server runs `yt-dlp -J <url>` to retrieve all available formats and returns them as structured JSON.

### 3. Select a Format

The app categorizes formats into three groups:
- **Video + Audio (Combined)** - Ready-to-play files with both streams
- **Audio Only** - Best for music, podcasts, audio extraction
- **Video Only** - Highest quality video (FFmpeg merges with audio)

Each format shows resolution, FPS, codec, file extension, and estimated file size.

### 4. Download

Click **"Download Selected Format"**. The server:
1. Runs `yt-dlp -f <format_id> -o <temp>` to download the file
2. Streams the completed file back with `Content-Disposition: attachment`
3. The browser saves it directly to your Downloads folder
4. Temp files are cleaned up automatically

---

## API Endpoints

### `POST /api/formats`
Fetch available formats for a YouTube video.

**Request body:**
```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

**Response:**
```json
{
  "success": true,
  "videoInfo": {
    "title": "Video Title",
    "uploader": "Channel Name",
    "duration": 180,
    "thumbnail": "https://i.ytimg.com/...",
    "webpage_url": "https://www.youtube.com/watch?v=..."
  },
  "formats": [
    {
      "format_id": "22",
      "qualityLabel": "720p",
      "resolution": "1280x720",
      "fps": 30,
      "ext": "mp4",
      "filesize": "45.2 MB",
      "isAudioOnly": false,
      "hasBoth": true,
      "label": "720p MP4 [avc1] (+audio) - 45.2 MB"
    }
  ],
  "categories": { ... },
  "ffmpegAvailable": true
}
```

### `GET /api/download?url=...&format_id=...`
Download a video in the selected format. Returns the file as an attachment.

**Query parameters:**
- `url` - YouTube video URL
- `format_id` - Selected format ID from /formats response

**Response:** File stream with `Content-Disposition: attachment` header.

### `GET /api/check-deps`
Check if yt-dlp and FFmpeg are installed and accessible.

---

## Error Handling

The server detects and reports user-friendly errors:

| Error | Cause | Message |
|-------|-------|---------|
| YTDLP_NOT_FOUND | yt-dlp not installed | "yt-dlp is not installed or not found in PATH." |
| MISSING_URL | No URL provided | "Please provide a YouTube URL." |
| INVALID_URL | Non-YouTube URL | "Invalid YouTube URL." |
| VIDEO_UNAVAILABLE | Deleted/private video | "Video not found." |
| AGE_RESTRICTED | Age-gated content | "This video is age-restricted." |
| GEO_BLOCKED | Region-locked | "This video is not available in your region." |
| PRIVATE_VIDEO | Private upload | "This is a private video." |
| SIGNIN_REQUIRED | Login needed | "This video requires login." |
| NO_FORMATS | No formats found | "No download formats available." |
| DOWNLOAD_ERROR | General failure | "Download failed." |

---

## Folder Structure

```
youtube-downloader/
├── public/
│   └── index.html          # Frontend (dark theme, embedded CSS/JS)
├── server.js               # Express server with /formats & /download
├── package.json            # Node dependencies & scripts
├── README.md               # This file
└── temp_downloads/         # Auto-created temp folder for downloads
```

---

## Security Notes

- **No shell injection:** The server uses `child_process.execFile()` with an argument array, never `exec()` or shell string concatenation.
- **Input validation:** URLs are validated with regex before processing.
- **Temp file cleanup:** Downloaded files are automatically deleted after serving or after 1 hour via a cleanup interval.
- **Timeout protection:** All yt-dlp calls have timeouts (30s for metadata, 5min for downloads).

---

## Troubleshooting

### "yt-dlp is not installed or not found in PATH"
- Make sure yt-dlp is installed: `pip3 install yt-dlp`
- Verify it's in PATH: `yt-dlp --version`
- On Windows, you may need to add Python Scripts folder to PATH
- As a fallback, place the `yt-dlp` or `yt-dlp.exe` binary directly in the project folder

### "FFmpeg not found"
- Install FFmpeg for video+audio merging support
- The app works without it for pre-merged formats only

### "Failed to fetch video formats"
- Check your internet connection
- The video may be private, deleted, or geo-blocked
- yt-dlp may need updating: `pip3 install -U yt-dlp`

### Download starts but file is corrupted
- Make sure FFmpeg is installed for merged formats
- Try a different format (Combined formats are most reliable)
- Some very high-res formats (4K+) may require more RAM

---

## Legal Notice

**This tool is for personal, educational use only.**

By using this application, you agree to:
- Respect YouTube's Terms of Service
- Only download content you have permission to access
- Not use this tool for copyright infringement
- Comply with all applicable laws in your jurisdiction

The developers are not responsible for any misuse of this software. You are solely responsible for ensuring your use complies with YouTube's Terms of Service and all relevant copyright laws.

This tool uses yt-dlp's default, non-circumvention behavior. It does not implement any DRM bypass or copyright protection circumvention.

---

## License

MIT
048b3a6 (initial commit)
