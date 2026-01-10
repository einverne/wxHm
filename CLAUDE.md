# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**wxHm** (WeChat LiveCode Manager) is a Flask-based web application that solves the problem of WeChat group QR codes expiring after 7 days. It provides a dynamic "live code" system where a fixed URL always serves the most recently uploaded QR code for each group.

**Tech Stack**: Flask 2.x, SQLite, Pillow (image processing), ECharts 5.x (data visualization), wsrv.nl CDN

## Development Commands

### Starting the Application

```bash
# Production mode (uses Gunicorn with 4 workers on port 8092)
./start.sh

# Development mode (Flask debug server)
python app.py
```

### Stopping the Application

```bash
./stop.sh
```

### Installing Dependencies

```bash
pip install -r requirements.txt
```

### Key URLs After Starting

- Admin panel: `http://localhost:8092/admin`
- Statistics dashboard: `http://localhost:8092/admin/stats`
- Group QR page: `http://localhost:8092/group/<group_name>`

## Architecture & Key Design Patterns

### Data Flow Architecture

1. **Upload Flow**: Admin uploads image → PIL converts to WebP (80% quality) → Stored in `uploads/<group_name>/qr_<timestamp>.webp`
2. **Access Flow**: User visits `/group/<group_name>` → System finds newest valid QR → Image served via wsrv.nl CDN → Visit logged to SQLite with device fingerprint
3. **Statistics**: ECharts pulls 7-day PV/UV trends + today's device distribution (iOS/Android/Windows/Mac/Linux) from `VisitLog` table

### Critical Architectural Decisions

**Proxy Compatibility**: Uses `ProxyFix` middleware (app.py:11) to correctly extract real client IPs from `X-Forwarded-For` header when behind Cloudflare/Nginx. Must maintain this when modifying request handling.

**HTTPS Enforcement**: The `wsrv_url` generation (app.py:74) forces HTTPS scheme via `request.host` to ensure wsrv.nl can fetch images. Changing to HTTP will break CDN mirroring.

**Referrer Policy**: The `no-referrer-when-downgrade` header (app.py:35) is deliberately set to prevent `strict-origin` policies from blocking cross-domain image loads. Do not tighten this policy.

**Automatic Expiration**:
- Files: `get_active_qr()` (app.py:38-49) automatically deletes QR codes older than 7 days during retrieval
- Data: `/admin/stats` route (app.py:99-100) purges `VisitLog` entries older than 7 days on every stats page load

### Database Schema

**VisitLog** table (app.py:24-30):
```python
- id: Integer (PK)
- group_name: String(50), indexed
- date: String(10) format 'YYYY-MM-DD', indexed
- ip: String(50) - client IP from X-Forwarded-For
- platform: String(20) - values: 'iOS', 'Android', 'Windows', 'Mac', 'Linux', 'Other'
```

### Device Detection Logic

The `group_page()` route (app.py:57-64) parses User-Agent strings:
- Mobile devices: Checks for 'iPhone'/'iPad' → iOS, else → Android
- Desktop: Checks for 'Windows' → Windows, 'Macintosh' → Mac, 'Linux' → Linux, else → Other

When modifying analytics, maintain this platform categorization for ECharts pie chart compatibility.

### Image Processing Pipeline

When uploading (app.py:113-115):
1. PIL opens uploaded file
2. If image mode is RGBA or P (palette), converts to RGB
3. Saves as WebP with 80% quality to balance size vs visual quality
4. Filename format: `qr_<unix_timestamp>.webp`

The WebP conversion is non-negotiable for performance - do not revert to PNG/JPG without explicit user approval.

### CDN Integration

The wsrv.nl CDN URL construction (app.py:74):
```python
f"https://wsrv.nl/?url={urllib.parse.quote(raw_url, safe='')}&we=1&v={int(time.time())}"
```
- `we=1`: Enable WebP output
- `v=<timestamp>`: Cache busting parameter

If modifying image serving, ensure raw URLs are properly URL-encoded and HTTPS-based.

## File Structure

```
.
├── app.py                 # Main Flask application (141 lines)
├── requirements.txt       # Python dependencies
├── start.sh              # Production startup script (Gunicorn)
├── stop.sh               # Process termination script
├── instance/
│   └── stats.db          # SQLite database (auto-created)
├── templates/
│   ├── admin.html        # Upload/manage groups interface
│   ├── stats.html        # ECharts analytics dashboard
│   ├── index.html        # Public QR code display page
│   └── home.html         # Project landing page
├── uploads/              # Auto-created group folders
│   └── <group_name>/
│       └── qr_*.webp     # Uploaded QR codes
└── logs/                 # Created by start.sh
    ├── access.log
    └── error.log
```

## Configuration

**Admin Password**: Hardcoded in `app.py:19` as `ADMIN_PASSWORD = 'admin123'`. Change this before deploying.

**Expiration Days**: `EXPIRE_DAYS = 7` (app.py:20) controls both file cleanup and stats retention.

**Server Port**: Default 8092 in both `app.py:141` (dev) and `start.sh:5` (prod).

## Important Implementation Notes

### When Adding Routes
- Always use `@app.after_request` decorator pattern for global response headers (see app.py:33-36)
- Protected admin routes should check `request.form.get('password') == ADMIN_PASSWORD` before mutations

### When Modifying Statistics
- The `stats_result` dictionary (app.py:86-96) structure is consumed by ECharts in `stats.html` - maintain the `{"trend": [...], "pie": [...]}` schema
- Date filtering uses string comparison on 'YYYY-MM-DD' format - do not change date column type to DateTime without migration

### When Handling File Operations
- Group names are user-controlled and used in file paths - sanitize if allowing special characters
- Use `os.path.join()` for all path construction (already done correctly throughout)
- The `shutil.rmtree()` in `delete_group()` (app.py:129) has no confirmation - consider adding safeguards if exposing to less trusted admins

### Testing Considerations
- No automated tests exist - when adding features, manually verify:
  1. Upload flow with RGBA/P mode images
  2. Proxy header handling when behind reverse proxy
  3. Device detection across iOS/Android/desktop browsers
  4. 7-day cleanup logic near expiration boundaries

## Deployment Notes

When deploying behind Nginx, ensure proxy headers are configured:
```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

The application expects these headers for correct IP logging and HTTPS URL generation.
