import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { scrapeImagesWithSocket } from './scraper.ts';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: '*',
  },
});

const PORT = process.env.PORT || 3000;

// Serve static files
app.use(express.static(path.join(__dirname, '../public')));

// Download endpoint
app.get('/download/:filename', (req, res) => {
  const filename = req.params.filename;
  const filepath = path.join(process.cwd(), filename);

  // Security: prevent directory traversal
  if (!filename.startsWith('images-') || !filename.endsWith('.zip')) {
    return res.status(400).send('Invalid filename');
  }

  if (!fs.existsSync(filepath)) {
    return res.status(404).send('File not found');
  }

  res.download(filepath, filename, (err) => {
    if (err) {
      console.error('Download error:', err);
    }
    // Clean up file after download
    setTimeout(() => {
      if (fs.existsSync(filepath)) {
        fs.rmSync(filepath);
      }
    }, 5000);
  });
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('start-scraping', async (data) => {
    const { urls } = data;

    try {
      await scrapeImagesWithSocket(urls, socket);
    } catch (error) {
      socket.emit('error', {
        message: error instanceof Error ? error.message : 'Unknown error occurred',
      });
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

httpServer.listen(PORT, () => {
  console.log(`\n✓ Image Extractor Server running on http://localhost:${PORT}`);
  console.log(`  Open your browser and navigate to http://localhost:${PORT}\n`);
});
