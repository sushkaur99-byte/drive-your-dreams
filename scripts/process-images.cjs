const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const targetVehicles = [
  { slug: 'hyundai-creta', view: 'rear', file: 'File:Hyundai Creta (Rear), Jakarta, Indonesia.jpg' },
  { slug: 'hyundai-creta', view: 'interior', file: 'File:Hyundai Creta SU2 1.5 GLS - interior view.jpg' },
  { slug: 'mahindra-xuv700', view: 'interior', file: 'File:2021 Mahindra XUV700 2.2 AX7 (India) interior.png' },
  { slug: 'honda-city', view: 'rear', file: 'File:Honda City GN2 1.5 V Platinum White Pearl - rear.jpg' },
  { slug: 'honda-city', view: 'side', file: 'File:2024 Honda City RS - Sideview.jpg' },
  { slug: 'honda-city', view: 'interior', file: 'File:Honda City GN2 1.5 V - interior view.jpg' },
  { slug: 'mahindra-scorpio-classic', view: 'rear', file: 'File:Mahindra Scorpio (first generation) (rear), Kuala Lumpur.jpg' },
  { slug: 'kia-sonet', view: 'rear', file: 'File:Kia Sonet rear view (India).png' },
  { slug: 'kia-sonet', view: 'interior', file: 'File:Kia Sonet interior (India).png' },
  { slug: 'maruti-suzuki-ciaz', view: 'side', file: 'File:2016-2017 Suzuki Ciaz GLX 1.4 VC41S (20210922).jpg' },
  { slug: 'maruti-suzuki-ciaz', view: 'interior', file: 'File:Suzuki Ciaz interior.jpg' },
  { slug: 'kia-carens', view: 'rear', file: 'File:2022 Kia Carens 1.4 Luxury Plus (India) rear view.png' },
  { slug: 'kia-carens', view: 'interior', file: 'File:2022 Kia Carens 1.4 Premiere (Indonesia) interior.jpg' },
  { slug: 'hyundai-venue', view: 'rear', file: 'File:2023 Hyundai Venue base rear.jpg' },
  { slug: 'hyundai-venue', view: 'interior', file: 'File:Hyundai Venue QX1 Black Interior (1).jpg' },
  { slug: 'audi-a6-matrix', view: 'interior', file: 'File:Audi A6 C7 Black Perforated Valcona Walnut Layered Wood (5).jpg' },
  { slug: 'bmw-520d', view: 'rear', file: 'File:BMW 530d (F10) rear 20100821.jpg' },
  { slug: 'bmw-520d', view: 'interior', file: 'File:BMW 535i interior.jpg' },
  { slug: 'mahindra-thar-roxx', view: 'rear', file: 'File:Mahindra Thar in maroon, rear right.jpg' },
  { slug: 'mahindra-thar-roxx', view: 'side', file: 'File:Mahindra Thar SUV in "Red Rage" color at Ashiana Brahmanda, East Singbhum India (Ank Kumar, Infosys limited) 01.jpg' }
];

async function getImageUrl(filename) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&titles=' + encodeURIComponent(filename) + '&prop=imageinfo&iiprop=url|size|mime&format=json';
  const res = await fetch(url, { headers: { 'User-Agent': 'DYDImageBot/1.0 (https://driveyourdreams.in; contact@driveyourdreams.in)' } });
  const data = await res.json();
  const pages = data.query.pages;
  for (const k in pages) {
    if (pages[k].imageinfo && pages[k].imageinfo[0]) {
      return pages[k].imageinfo[0].url;
    }
  }
  return null;
}

async function processImage(buffer, outPath) {
  const image = sharp(buffer);
  const meta = await image.metadata();
  let pipeline = image;
  if (meta.width > 1280) {
    pipeline = pipeline.resize(1280, null, { withoutEnlargement: true });
  }
  const processedBuffer = await pipeline.jpeg({ quality: 85, progressive: true }).toBuffer();
  fs.writeFileSync(outPath, processedBuffer);
  const finalMeta = await sharp(processedBuffer).metadata();
  return {
    width: finalMeta.width,
    height: finalMeta.height,
    size: processedBuffer.length
  };
}

async function main() {
  console.log('Starting download and image optimization...');
  const results = [];

  for (const item of targetVehicles) {
    const dir = path.join('public/images/vehicles', item.slug);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const outPath = path.join(dir, `${item.view}.jpg`);

    try {
      console.log(`Fetching URL for ${item.slug} (${item.view})...`);
      const imgUrl = await getImageUrl(item.file);
      if (!imgUrl) {
        console.error(`Could not get URL for ${item.file}`);
        continue;
      }
      console.log(`Downloading ${imgUrl}...`);
      const imgRes = await fetch(imgUrl, { headers: { 'User-Agent': 'DYDImageBot/1.0 (https://driveyourdreams.in; contact@driveyourdreams.in)' } });
      if (!imgRes.ok) {
        console.error(`Failed to download ${imgUrl}: status ${imgRes.status}`);
        continue;
      }
      const arrayBuffer = await imgRes.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const dimensions = await processImage(buffer, outPath);
      console.log(`Successfully saved ${outPath}: ${dimensions.width}x${dimensions.height} (${Math.round(dimensions.size / 1024)} KB)`);
      results.push({
        slug: item.slug,
        view: item.view,
        src: `/images/vehicles/${item.slug}/${item.view}.jpg`,
        width: dimensions.width,
        height: dimensions.height
      });
    } catch (err) {
      console.error(`Error processing ${item.slug} ${item.view}:`, err.message);
    }
    // Polite delay for Wikimedia Commons
    await new Promise(r => setTimeout(r, 600));
  }

  // Also optimize any previously downloaded oversized files!
  const existingFilesToOptimize = [
    'public/images/vehicles/mahindra-scorpio-n/rear.jpg',
    'public/images/vehicles/mahindra-xuv700/rear.jpg',
    'public/images/vehicles/hyundai-verna/rear.jpg',
    'public/images/vehicles/hyundai-verna/side.jpg',
    'public/images/vehicles/maruti-suzuki-ciaz/rear.jpg',
    'public/images/vehicles/hyundai-creta/side.jpg',
    'public/images/vehicles/audi-a6-matrix/side.jpg'
  ];

  for (const filePath of existingFilesToOptimize) {
    if (fs.existsSync(filePath)) {
      try {
        const buf = fs.readFileSync(filePath);
        const meta = await sharp(buf).metadata();
        if (meta.width > 1280 || buf.length > 500000) {
          console.log(`Optimizing existing file ${filePath} (${meta.width}x${meta.height}, ${Math.round(buf.length/1024)} KB)...`);
          let pipeline = sharp(buf);
          if (meta.width > 1280) {
            pipeline = pipeline.resize(1280, null, { withoutEnlargement: true });
          }
          const optBuf = await pipeline.jpeg({ quality: 85, progressive: true }).toBuffer();
          fs.writeFileSync(filePath, optBuf);
          const finalMeta = await sharp(optBuf).metadata();
          console.log(`Optimized ${filePath}: ${finalMeta.width}x${finalMeta.height} (${Math.round(optBuf.length/1024)} KB)`);
        }
      } catch (err) {
        console.error(`Error optimizing ${filePath}:`, err.message);
      }
    }
  }

  fs.writeFileSync('C:/Users/PC/.gemini/antigravity/brain/c2417007-8086-4276-a6b5-a96e95c4775f/scratch/new-photos.json', JSON.stringify(results, null, 2));
  console.log('Finished all vehicle photos!');
}

main();
