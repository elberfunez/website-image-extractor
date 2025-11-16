import { chromium } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';
import archiver from 'archiver';
import { URL } from 'url';

interface ImageInfo {
  url: string;
  filename: string;
}

async function downloadImage(imageUrl: string, downloadDir: string, filename: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const url = new URL(imageUrl);
      const protocol = url.protocol === 'https:' ? https : http;

      const file = fs.createWriteStream(path.join(downloadDir, filename));

      protocol
        .get(imageUrl, { timeout: 10000 }, (response) => {
          if (response.statusCode === 200) {
            response.pipe(file);
            file.on('finish', () => {
              file.close();
              resolve(true);
            });
          } else {
            file.destroy();
            resolve(false);
          }
        })
        .on('error', () => {
          file.destroy();
          resolve(false);
        });
    } catch {
      resolve(false);
    }
  });
}

function resolveUrl(baseUrl: string, relativeUrl: string): string {
  try {
    return new URL(relativeUrl, baseUrl).toString();
  } catch {
    return '';
  }
}

function getFilenameFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    let filename = path.basename(pathname) || 'image.jpg';

    // If filename has no extension, add a default one
    if (!path.extname(filename)) {
      filename += '.jpg';
    }

    return filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  } catch {
    return 'image.jpg';
  }
}

async function createZipFile(sourceDir: string, outputZip: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const output = fs.createWriteStream(outputZip);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => resolve());
    archive.on('error', (err) => reject(err));

    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

async function scrapeImagesFromUrl(
  browser: any,
  url: string,
  allImages: ImageInfo[],
  seenUrls: Set<string>
): Promise<{ count: number; failed: number }> {
  console.log(`Loading: ${url}`);
  let successCount = 0;
  let failureCount = 0;

  try {
    const page = await browser.newPage();

    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });

    // Extract all image URLs
    const images = await page.evaluate(() => {
      const imgElements = document.querySelectorAll('img');
      const imageData: { src?: string; alt?: string }[] = [];

      imgElements.forEach((img) => {
        if (img.src) {
          imageData.push({
            src: img.src,
            alt: img.alt || 'image',
          });
        }
      });

      return imageData;
    });

    console.log(`  Found ${images.length} images`);

    // Resolve relative URLs and prepare download list
    images.forEach((img) => {
      const absoluteUrl = resolveUrl(url, img.src!);

      if (absoluteUrl && !seenUrls.has(absoluteUrl)) {
        seenUrls.add(absoluteUrl);
        let filename = getFilenameFromUrl(absoluteUrl);

        // Handle duplicate filenames
        let counter = 1;
        const baseName = path.parse(filename);
        let uniqueFilename = filename;
        while (allImages.some((i) => i.filename === uniqueFilename)) {
          uniqueFilename = `${baseName.name}_${counter}${baseName.ext}`;
          counter++;
        }

        allImages.push({
          url: absoluteUrl,
          filename: uniqueFilename,
        });
        successCount++;
      }
    });

    await page.close();
  } catch (error) {
    console.error(`  Error loading ${url}:`, error instanceof Error ? error.message : error);
    failureCount++;
  }

  return { count: successCount, failed: failureCount };
}

async function scrapeImages(urls: string[]): Promise<void> {
  let browser;
  const tempDir = path.join(process.cwd(), `temp-images-${Date.now()}`);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const zipFilename = `images-${timestamp}.zip`;
  const zipPath = path.join(process.cwd(), zipFilename);

  try {
    // Create temporary directory
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    console.log(`Processing ${urls.length} website(s)...\n`);

    // Launch browser once for all URLs
    browser = await chromium.launch({ headless: true });

    // Collect images from all URLs
    const allImages: ImageInfo[] = [];
    const seenUrls = new Set<string>();

    for (let i = 0; i < urls.length; i++) {
      console.log(`\n[${i + 1}/${urls.length}] ${urls[i]}`);
      await scrapeImagesFromUrl(browser, urls[i], allImages, seenUrls);
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`Total unique images found: ${allImages.length}\n`);

    if (allImages.length === 0) {
      console.log('No images found on any of the websites.');
      return;
    }

    // Download all images
    console.log(`Downloading ${allImages.length} images...\n`);
    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < allImages.length; i++) {
      const image = allImages[i];
      process.stdout.write(`[${i + 1}/${allImages.length}] ${image.filename}...`);

      const success = await downloadImage(image.url, tempDir, image.filename);

      if (success) {
        console.log(' ✓');
        successCount++;
      } else {
        console.log(' ✗');
        failureCount++;
      }
    }

    console.log(`\n${'='.repeat(50)}`);
    console.log(`Download complete: ${successCount} successful, ${failureCount} failed\n`);

    // Create zip file
    if (successCount > 0) {
      console.log(`Creating zip file: ${zipFilename}`);
      await createZipFile(tempDir, zipPath);
      console.log(`✓ Images saved to: ${zipPath}\n`);
    } else {
      console.log('No images were downloaded successfully.');
    }
  } catch (error) {
    console.error('Error during scraping:', error);
    process.exit(1);
  } finally {
    // Cleanup
    if (browser) {
      await browser.close();
    }

    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

// Main execution
const args = process.argv.slice(2);

// Parse URLs from arguments or environment variable
let urls: string[] = [];

if (args.length > 0) {
  // All command line arguments are treated as URLs
  urls = args;
} else {
  const envUrl = process.env.IMAGE_SCRAPER_URLS || process.env.IMAGE_SCRAPER_URL;
  if (envUrl) {
    // Support comma-separated URLs in environment variable
    urls = envUrl.split(',').map((u) => u.trim()).filter((u) => u.length > 0);
  }
}

if (urls.length === 0) {
  console.error('Usage: npm start <URL1> [URL2] [URL3] ...');
  console.error('or set IMAGE_SCRAPER_URLS environment variable (comma-separated)');
  console.error('\nExamples:');
  console.error('  npm start https://example.com https://another.com');
  console.error('  IMAGE_SCRAPER_URLS="https://example.com,https://another.com" npm start');
  process.exit(1);
}

// Validate all URLs
const invalidUrls: string[] = [];
urls.forEach((url) => {
  try {
    new URL(url);
  } catch {
    invalidUrls.push(url);
  }
});

if (invalidUrls.length > 0) {
  console.error('Invalid URL(s) provided:');
  invalidUrls.forEach((url) => console.error(`  - ${url}`));
  process.exit(1);
}

scrapeImages(urls);
