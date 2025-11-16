import { chromium } from 'playwright';
import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as http from 'http';
import archiver from 'archiver';
import { URL } from 'url';
import { Socket } from 'socket.io';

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
  seenUrls: Set<string>,
  socket: Socket,
  current: number,
  total: number
): Promise<{ count: number; failed: number }> {
  socket.emit('website-progress', { url, current, total });

  let successCount = 0;
  let failureCount = 0;

  try {
    const page = await browser.newPage();

    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });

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

    socket.emit('log', { message: `  Found ${images.length} images on ${url}` });

    images.forEach((img) => {
      const absoluteUrl = resolveUrl(url, img.src!);

      if (absoluteUrl && !seenUrls.has(absoluteUrl)) {
        seenUrls.add(absoluteUrl);
        let filename = getFilenameFromUrl(absoluteUrl);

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
    const errorMsg = error instanceof Error ? error.message : String(error);
    socket.emit('log', { message: `  Error loading ${url}: ${errorMsg}` });
    failureCount++;
  }

  return { count: successCount, failed: failureCount };
}

export async function scrapeImagesWithSocket(urls: string[], socket: Socket): Promise<void> {
  let browser;
  const tempDir = path.join(process.cwd(), `temp-images-${Date.now()}`);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const zipFilename = `images-${timestamp}.zip`;
  const zipPath = path.join(process.cwd(), zipFilename);

  try {
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    socket.emit('websites-total', { total: urls.length });
    socket.emit('log', { message: `Processing ${urls.length} website(s)...` });

    browser = await chromium.launch({ headless: true });

    const allImages: ImageInfo[] = [];
    const seenUrls = new Set<string>();

    for (let i = 0; i < urls.length; i++) {
      await scrapeImagesFromUrl(browser, urls[i], allImages, seenUrls, socket, i + 1, urls.length);
    }

    socket.emit('log', { message: '═'.repeat(50) });
    socket.emit('log', { message: `Total unique images found: ${allImages.length}` });

    if (allImages.length === 0) {
      socket.emit('log', { message: 'No images found on any of the websites.' });
      socket.emit('complete', { successCount: 0, zipFile: '' });
      return;
    }

    socket.emit('images-total', { total: allImages.length });
    socket.emit('log', { message: `\nDownloading ${allImages.length} images...` });

    let successCount = 0;
    let failureCount = 0;

    for (let i = 0; i < allImages.length; i++) {
      const image = allImages[i];
      socket.emit('image-progress', { filename: image.filename, current: i + 1, total: allImages.length });

      const success = await downloadImage(image.url, tempDir, image.filename);

      if (success) {
        successCount++;
      } else {
        failureCount++;
        socket.emit('log', { message: `  Failed to download: ${image.filename}` });
      }
    }

    socket.emit('log', { message: '═'.repeat(50) });
    socket.emit('log', { message: `Download complete: ${successCount} successful, ${failureCount} failed` });

    if (successCount > 0) {
      socket.emit('log', { message: `\nCreating zip file: ${zipFilename}` });
      await createZipFile(tempDir, zipPath);
      socket.emit('log', { message: `✓ Images saved to: ${zipPath}` });

      socket.emit('complete', { successCount, zipFile: zipFilename });
    } else {
      socket.emit('log', { message: 'No images were downloaded successfully.' });
      socket.emit('complete', { successCount: 0, zipFile: '' });
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    socket.emit('log', { message: `Error during scraping: ${errorMsg}` });
    throw error;
  } finally {
    if (browser) {
      await browser.close();
    }

    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
