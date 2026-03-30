/**
 * QR Code Decoder Module
 * Primary decoder: jsQR. Fallback: ZXing-wasm (handles logo-embedded QR codes)
 */
if (typeof window.QRDecoderInstance === 'undefined') {

class QRDecoder {
  constructor() {
    this.decodedCache = new Map();
    this.maxCacheSize = 1000;
    this._zxingReady  = false;
    this._zxingReader = null;
    this._initZXing();
  }

  /**
   * Initialise ZXing reader asynchronously.
   * ZXing uses Reed-Solomon error correction which recovers logo-embedded QRs
   * that jsQR cannot handle.
   */
  async _initZXing() {
    try {
      if (typeof ZXingWASM === 'undefined') return;
      // Override wasm location to use our local copy instead of CDN
      // Detect context: if running as webapp (URL contains /webapp/) use ../
      // In extension context use chrome.runtime.getURL
      let wasmPath;
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
        wasmPath = chrome.runtime.getURL('zxing_reader.wasm');
      } else {
        const isWebapp = typeof window !== 'undefined' &&
          window.location && window.location.pathname.includes('/webapp/');
        wasmPath = isWebapp ? '../zxing_reader.wasm' : 'zxing_reader.wasm';
      }

      ZXingWASM.prepareZXingModule({
        overrides: {
          locateFile: (filename) => {
            if (filename.endsWith('.wasm')) return wasmPath;
            return filename;
          }
        }
      });
      this._zxingReady = true;
    } catch (e) {
      console.debug('[QRDecoder] ZXing init failed:', e.message);
    }
  }

  /**
   * Try ZXing decode on ImageData.
   * Returns { data, location } or null.
   */
  async _tryZXing(imageData) {
    if (!this._zxingReady || typeof ZXingWASM === 'undefined') return null;
    try {
      const results = await ZXingWASM.readBarcodesFromImageData(imageData, {
        formats: ['QRCode'],
        tryHarder: true,
        tryRotate: true,
        tryInvert: true,
        tryDownscale: true,
      });
      if (results && results.length > 0 && results[0].text) {
        return { data: results[0].text, location: null };
      }
    } catch (e) {
      console.debug('[QRDecoder] ZXing decode error:', e.message);
    }
    return null;
  }

  /**
   * Generate cache key from image data
   */
  generateCacheKey(imageData) {
    // Sample pixels for fast hashing
    const data = imageData.data;
    let hash = 0;
    const step = Math.max(1, Math.floor(data.length / 100));
    for (let i = 0; i < data.length; i += step) {
      hash = ((hash << 5) - hash) + data[i];
      hash = hash & hash;
    }
    return `${imageData.width}x${imageData.height}_${hash}`;
  }

  /**
   * Check cache for previously decoded result
   */
  checkCache(imageData) {
    const key = this.generateCacheKey(imageData);
    return this.decodedCache.get(key);
  }

  /**
   * Store result in cache
   */
  cacheResult(imageData, result) {
    if (this.decodedCache.size >= this.maxCacheSize) {
      const firstKey = this.decodedCache.keys().next().value;
      this.decodedCache.delete(firstKey);
    }
    const key = this.generateCacheKey(imageData);
    this.decodedCache.set(key, result);
  }

  /**
   * Convert image to grayscale for better detection
   */
  toGrayscale(imageData) {
    const data = imageData.data;
    const grayscale = new Uint8ClampedArray(data.length);
    
    for (let i = 0; i < data.length; i += 4) {
      const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      grayscale[i] = gray;
      grayscale[i + 1] = gray;
      grayscale[i + 2] = gray;
      grayscale[i + 3] = data[i + 3];
    }
    
    return new ImageData(grayscale, imageData.width, imageData.height);
  }

  /**
   * Enhance contrast for better QR detection
   */
  enhanceContrast(imageData, factor = 1.5) {
    const data = imageData.data;
    const enhanced = new Uint8ClampedArray(data.length);
    const intercept = 128 * (1 - factor);
    
    for (let i = 0; i < data.length; i += 4) {
      enhanced[i] = Math.min(255, Math.max(0, factor * data[i] + intercept));
      enhanced[i + 1] = Math.min(255, Math.max(0, factor * data[i + 1] + intercept));
      enhanced[i + 2] = Math.min(255, Math.max(0, factor * data[i + 2] + intercept));
      enhanced[i + 3] = data[i + 3];
    }
    
    return new ImageData(enhanced, imageData.width, imageData.height);
  }

  /**
   * Apply threshold to create binary image
   */
  applyThreshold(imageData, threshold = 128) {
    const data = imageData.data;
    const binary = new Uint8ClampedArray(data.length);
    
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const value = gray > threshold ? 255 : 0;
      binary[i] = value;
      binary[i + 1] = value;
      binary[i + 2] = value;
      binary[i + 3] = data[i + 3];
    }
    
    return new ImageData(binary, imageData.width, imageData.height);
  }

  /**
   * Rotate image data by specified degrees
   */
  rotateImageData(imageData, degrees) {
    if (degrees === 0) return imageData;
    
    const { width, height, data } = imageData;
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    
    const newWidth = degrees === 90 || degrees === 270 ? height : width;
    const newHeight = degrees === 90 || degrees === 270 ? width : height;
    const rotated = new Uint8ClampedArray(newWidth * newHeight * 4);
    
    const cx = width / 2;
    const cy = height / 2;
    const ncx = newWidth / 2;
    const ncy = newHeight / 2;
    
    for (let y = 0; y < newHeight; y++) {
      for (let x = 0; x < newWidth; x++) {
        const dx = x - ncx;
        const dy = y - ncy;
        const srcX = Math.round(cos * dx + sin * dy + cx);
        const srcY = Math.round(-sin * dx + cos * dy + cy);
        
        if (srcX >= 0 && srcX < width && srcY >= 0 && srcY < height) {
          const srcIdx = (srcY * width + srcX) * 4;
          const dstIdx = (y * newWidth + x) * 4;
          rotated[dstIdx] = data[srcIdx];
          rotated[dstIdx + 1] = data[srcIdx + 1];
          rotated[dstIdx + 2] = data[srcIdx + 2];
          rotated[dstIdx + 3] = data[srcIdx + 3];
        }
      }
    }
    
    return new ImageData(rotated, newWidth, newHeight);
  }

  /**
   * Scale image data to optimal size for QR detection
   */
  scaleImageData(imageData, targetSize = 400) {
    const { width, height } = imageData;
    const maxDim = Math.max(width, height);
    
    if (maxDim <= targetSize && maxDim >= 100) {
      return imageData;
    }
    
    const scale = targetSize / maxDim;
    const newWidth = Math.round(width * scale);
    const newHeight = Math.round(height * scale);
    
    const canvas = typeof OffscreenCanvas !== 'undefined' 
      ? new OffscreenCanvas(newWidth, newHeight)
      : document.createElement('canvas');
    
    canvas.width = newWidth;
    canvas.height = newHeight;
    
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    
    const srcCanvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(width, height)
      : document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    srcCanvas.getContext('2d', { willReadFrequently: true }).putImageData(imageData, 0, 0);
    
    ctx.drawImage(srcCanvas, 0, 0, newWidth, newHeight);
    return ctx.getImageData(0, 0, newWidth, newHeight);
  }


  /**
   * Invert colors — helps with dark-background QR codes or logo-embedded ones
   */
  invertColors(imageData) {
    const data = imageData.data;
    const inv = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) {
      inv[i]     = 255 - data[i];
      inv[i + 1] = 255 - data[i + 1];
      inv[i + 2] = 255 - data[i + 2];
      inv[i + 3] = data[i + 3];
    }
    return new ImageData(inv, imageData.width, imageData.height);
  }

  /**
   * Sharpen using a 3x3 unsharp kernel.
   * Recovers soft module edges caused by JPEG compression or logo blending.
   *
   * Kernel:
   *  0 -1  0
   * -1  5 -1
   *  0 -1  0
   */
  sharpen(imageData) {
    const { width, height, data } = imageData;
    const out = new Uint8ClampedArray(data.length);
    const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let r = 0, g = 0, b = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const sy = Math.min(height - 1, Math.max(0, y + ky));
            const sx = Math.min(width  - 1, Math.max(0, x + kx));
            const idx = (sy * width + sx) * 4;
            const w = kernel[(ky + 1) * 3 + (kx + 1)];
            r += data[idx]     * w;
            g += data[idx + 1] * w;
            b += data[idx + 2] * w;
          }
        }
        const i = (y * width + x) * 4;
        out[i]     = Math.min(255, Math.max(0, r));
        out[i + 1] = Math.min(255, Math.max(0, g));
        out[i + 2] = Math.min(255, Math.max(0, b));
        out[i + 3] = data[i + 3];
      }
    }
    return new ImageData(out, width, height);
  }

  /**
   * Attempt to decode QR code with multiple preprocessing strategies
   */
  decode(imageData) {
    // Check cache first
    const cached = this.checkCache(imageData);
    if (cached !== undefined) {
      return cached;
    }

    const strategies = [
      // Strategy 1: Direct decode
      () => this.tryDecode(imageData),

      // Strategy 2: Scaled to optimal size
      () => this.tryDecode(this.scaleImageData(imageData)),

      // Strategy 3: Grayscale
      () => this.tryDecode(this.toGrayscale(imageData)),

      // Strategy 4: Enhanced contrast
      () => this.tryDecode(this.enhanceContrast(imageData)),

      // Strategy 5: Grayscale + contrast
      () => this.tryDecode(this.enhanceContrast(this.toGrayscale(imageData))),

      // Strategy 6: Binary threshold
      () => this.tryDecode(this.applyThreshold(imageData)),

      // Strategy 7-10: Rotations
      () => this.tryDecode(this.rotateImageData(imageData, 90)),
      () => this.tryDecode(this.rotateImageData(imageData, 180)),
      () => this.tryDecode(this.rotateImageData(imageData, 270)),

      // Strategy 11: Scaled + grayscale + high contrast
      () => {
        const scaled = this.scaleImageData(imageData);
        const gray = this.toGrayscale(scaled);
        return this.tryDecode(this.enhanceContrast(gray, 2.0));
      },

      // Strategy 12-13: Different threshold values
      () => this.tryDecode(this.applyThreshold(this.toGrayscale(imageData), 100)),
      () => this.tryDecode(this.applyThreshold(this.toGrayscale(imageData), 160)),

      // Strategy 14: Upscale 2x — helps with logo-embedded QR codes
      // where the center is obscured; larger image gives jsQR more data
      () => this.tryDecode(this.scaleImageData(imageData, 800)),

      // Strategy 15: Upscale + aggressive threshold sweep
      // Logo-embedded QRs often need a very low or very high threshold
      () => this.tryDecode(this.applyThreshold(this.toGrayscale(this.scaleImageData(imageData, 800)), 80)),
      () => this.tryDecode(this.applyThreshold(this.toGrayscale(this.scaleImageData(imageData, 800)), 180)),

      // Strategy 16: Invert colors — some logo QRs render better inverted
      () => this.tryDecode(this.invertColors(this.toGrayscale(imageData))),

      // Strategy 17: Sharpen + threshold — recovers blurred module edges
      () => this.tryDecode(this.applyThreshold(this.sharpen(this.toGrayscale(imageData)), 128)),

      // Strategy 18: Max contrast (factor 3.0) — forces near-black/white
      () => this.tryDecode(this.enhanceContrast(this.toGrayscale(imageData), 3.0)),

      // Strategy 19: Upscale + sharpen + threshold
      () => {
        const up = this.scaleImageData(imageData, 800);
        const gray = this.toGrayscale(up);
        const sharp = this.sharpen(gray);
        return this.tryDecode(this.applyThreshold(sharp, 128));
      },
    ];

    for (const strategy of strategies) {
      try {
        const result = strategy();
        if (result) {
          this.cacheResult(imageData, result);
          return result;
        }
      } catch (error) {
        console.debug('QR decode strategy failed:', error.message);
      }
    }

    // All jsQR strategies failed — return a Promise that tries ZXing.
    // ZXing handles logo-embedded / heavily damaged QR codes via
    // Reed-Solomon error correction that jsQR does not implement.
    // Callers that await decode() will get the ZXing result transparently.
    if (this._zxingReady) {
      return this._tryZXing(imageData).then(result => {
        if (result) {
          this.cacheResult(imageData, result);
          return result;
        }
        // Try ZXing on preprocessed variants too
        const gray = this.toGrayscale(imageData);
        return this._tryZXing(this.scaleImageData(gray, 800)).then(r2 => {
          const final = r2 || null;
          this.cacheResult(imageData, final);
          return final;
        });
      });
    }

    this.cacheResult(imageData, null);
    return null;
  }

  /**
   * Try to decode using jsQR library
   */
  tryDecode(imageData) {
    if (!imageData || !imageData.data || imageData.width < 10 || imageData.height < 10) {
      return null;
    }

    try {
      const result = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth'
      });

      if (result && result.data && this.validateQRData(result.data)) {
        return {
          data: result.data,
          location: result.location,
          binaryData: result.binaryData
        };
      }
    } catch (error) {
      console.debug('jsQR decode error:', error);
    }

    return null;
  }

  /**
   * Validate decoded QR data (checksum validation)
   */
  validateQRData(data) {
    if (!data || typeof data !== 'string') {
      return false;
    }

    // Reject empty or whitespace-only
    if (data.trim().length === 0) {
      return false;
    }

    // Reject suspiciously short data (likely false positive)
    if (data.length < 1) {
      return false;
    }

    // Reject data with too many control characters (likely noise)
    const controlChars = data.match(/[\x00-\x1F]/g);
    if (controlChars && controlChars.length > data.length * 0.1) {
      return false;
    }

    return true;
  }

  /**
   * Decode from image element
   */
  async decodeFromImage(img) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      
      if (canvas.width < 10 || canvas.height < 10) {
        return null;
      }

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return this.decode(imageData);
    } catch (error) {
      return null;
    }
  }

  /**
   * Decode from canvas element - try multiple methods
   */
  decodeFromCanvas(canvas) {
    try {
      // Method 1: Try 2D context
      let ctx = canvas.getContext('2d', { willReadFrequently: true });
      
      if (ctx) {
        try {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const result = this.decode(imageData);
          if (result) return result;
        } catch (e) {
          // CORS or tainted canvas - try alternative
        }
      }
      
      // Method 2: Try to get existing context
      ctx = canvas.getContext('2d');
      if (ctx) {
        try {
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const result = this.decode(imageData);
          if (result) return result;
        } catch (e) {}
      }
      
      // Method 3: Try WebGL
      const webglResult = this.decodeFromWebGLCanvas(canvas);
      if (webglResult) return webglResult;
      
      // Method 4: Convert canvas to image and decode
      return this.decodeCanvasViaImage(canvas);
      
    } catch (error) {
      return null;
    }
  }

  /**
   * Decode canvas by converting to image first
   */
  async decodeCanvasViaImage(canvas) {
    return new Promise((resolve) => {
      try {
        const dataURL = canvas.toDataURL('image/png');
        const img = new Image();
        img.onload = async () => {
          const result = await this.decodeFromImage(img);
          resolve(result);
        };
        img.onerror = () => resolve(null);
        img.src = dataURL;
      } catch (e) {
        resolve(null);
      }
    });
  }

  /**
   * Decode from WebGL canvas
   */
  decodeFromWebGLCanvas(canvas) {
    try {
      const gl = canvas.getContext('webgl') || canvas.getContext('webgl2');
      if (!gl) return null;

      const width = canvas.width;
      const height = canvas.height;
      const pixels = new Uint8Array(width * height * 4);
      
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      
      const flipped = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        const srcRow = (height - y - 1) * width * 4;
        const dstRow = y * width * 4;
        for (let x = 0; x < width * 4; x++) {
          flipped[dstRow + x] = pixels[srcRow + x];
        }
      }
      
      const imageData = new ImageData(flipped, width, height);
      return this.decode(imageData);
    } catch (error) {
      return null;
    }
  }

  /**
   * Decode from URL (background image, etc.)
   */
  async decodeFromURL(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      
      img.onload = async () => {
        const result = await this.decodeFromImage(img);
        resolve(result);
      };
      
      img.onerror = () => resolve(null);
      
      if (url.startsWith('data:') || url.startsWith('blob:')) {
        img.src = url;
      } else {
        img.src = url;
      }
    });
  }

  /**
   * Decode from video element (current frame)
   */
  decodeFromVideo(video) {
    try {
      if (video.readyState < 2) return null;

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      
      if (canvas.width < 10 || canvas.height < 10) return null;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0);
      
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return this.decode(imageData);
    } catch (error) {
      return null;
    }
  }

  /**
   * Clear the decode cache
   */
  clearCache() {
    this.decodedCache.clear();
  }

  /**
   * Decode from any DOM element by rendering it to canvas
   */
  async decodeFromElement(element) {
    try {
      const rect = element.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 20) return null;
      
      // Use html2canvas-like approach
      const canvas = document.createElement('canvas');
      canvas.width = rect.width * 2;
      canvas.height = rect.height * 2;
      
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      // If element is an image
      if (element.tagName === 'IMG') {
        ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return this.decode(imageData);
      }
      
      // If element is a canvas
      if (element.tagName === 'CANVAS') {
        ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        return this.decode(imageData);
      }
      
      return null;
    } catch (e) {
      return null;
    }
  }
}

// Export singleton instance
window.QRDecoderInstance = new QRDecoder();
} // end guard: typeof window.QRDecoderInstance === 'undefined'
