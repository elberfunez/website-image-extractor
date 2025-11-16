# Image Extractor

A Playwright-based web scraper that extracts all images from any website and downloads them into a zip file.

## Features

- Extracts all images from a website using Playwright
- Handles both relative and absolute URLs
- Removes duplicate images automatically
- Downloads images concurrently for efficiency
- Creates a timestamped zip file with all images
- Provides progress feedback during download
- Handles errors gracefully

## Requirements

- Node.js 16+
- npm or yarn

## Installation

```bash
npm install
```

## Usage

### Command Line - Single URL

Run the scraper with a URL as an argument:

```bash
npm start https://example.com
```

### Command Line - Multiple URLs

Pass multiple URLs as arguments:

```bash
npm start https://example.com https://another.com https://yet-another.com
```

### Environment Variable - Single URL

Set the `IMAGE_SCRAPER_URL` environment variable:

```bash
export IMAGE_SCRAPER_URL=https://example.com
npm start
```

### Environment Variable - Multiple URLs

Set the `IMAGE_SCRAPER_URLS` environment variable (comma-separated):

```bash
export IMAGE_SCRAPER_URLS=https://example.com,https://another.com,https://yet-another.com
npm start
```

## Output

The script creates a zip file in the current working directory with the format:
```
images-YYYY-MM-DDTHH-mm-ss.zip
```

Example: `images-2025-11-15T14-30-45.zip`

## How It Works

1. **Launches Playwright browser** in headless mode
2. **Iterates through each URL** and:
   - Navigates to the URL and waits for network to be idle
   - **Extracts** all `<img>` tags from the page
   - **Resolves** relative URLs to absolute URLs
   - **Deduplicates** images by URL (removes duplicates across all websites)
3. **Downloads** all unique images from all websites to a temporary directory
4. **Creates** a zip file containing all downloaded images
5. **Cleans up** temporary files

## Error Handling

- Invalid URLs are validated before processing
- Failed image downloads are logged but don't stop the process
- Network timeouts are handled gracefully
- Progress is shown for each image download

## Examples

### Single Website

```bash
npm start https://unsplash.com
```

This will:
1. Load unsplash.com in Playwright
2. Extract all images from the page
3. Download them
4. Create `images-2025-11-15T14-30-45.zip` with all images

### Multiple Websites

```bash
npm start https://unsplash.com https://pexels.com https://pixabay.com
```

This will:
1. Load each website in Playwright
2. Extract all images from all pages
3. Deduplicate images across all sites
4. Download all unique images
5. Create `images-2025-11-15T14-30-45.zip` with images from all websites combined

## Troubleshooting

### No images found
- The website might be loading images dynamically with JavaScript
- Some websites block automated access - check the website's robots.txt and terms of service

### Download failures
- Check your internet connection
- Some images might be protected or require authentication
- The website might be rate-limiting requests

### Playwright browser issues
- Run `npx playwright install` to install browser binaries
- Check that you have sufficient disk space

## License

MIT
