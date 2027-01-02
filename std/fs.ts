// std/fs.ts
// RypeScript Standart Kütüphanesi - Dosya Sistemi, RAII FileHandle ve libc FFI

export declare function fopen(path: pointer, mode: pointer): pointer;
export declare function fclose(stream: pointer): i32;
export declare function fread(buf: pointer, size: i64, count: i64, stream: pointer): i64;
export declare function fwrite(buf: pointer, size: i64, count: i64, stream: pointer): i64;
export declare function fseek(stream: pointer, offset: i64, whence: i32): i32;
export declare function ftell(stream: pointer): i64;
export declare function remove(path: pointer): i32;
// Linux: mkdir(path, mode), Windows UCRT: mkdir(path) (2. argüman edx yok sayılır)
export declare function mkdir(path: pointer, mode: i32): i32;

export class FileHandle {
  fp: pointer;
  closed: boolean;

  constructor(fp: pointer) {
    this.fp = fp;
    this.closed = fp === null;
  }

  isOpen(): boolean {
    return !this.closed && this.fp !== null;
  }

  writeText(content: string): Result<i64, string> {
    if (this.closed || this.fp === null) {
      return Err("Dosya kolu kapalı");
    }
    let len: i64 = content.length;
    if (len <= 0) {
      return Ok(0);
    }
    let written: i64 = fwrite(content as pointer, 1, len, this.fp);
    if (written !== len) {
      return Err("Dosyaya tam yazılamadı");
    }
    return Ok(written);
  }

  readAll(): Result<string, string> {
    if (this.closed || this.fp === null) {
      return Err("Dosya kolu kapalı");
    }
    // SEEK_END = 2, SEEK_SET = 0
    fseek(this.fp, 0, 2);
    let size: i64 = ftell(this.fp);
    if (size < 0) {
      return Err("Dosya boyutu okunamadı");
    }
    fseek(this.fp, 0, 0);

    let buf: pointer = malloc(size + 1);
    if (buf === null) {
      return Err("Bellek yetersiz");
    }
    let readCount: i64 = 0;
    if (size > 0) {
      readCount = fread(buf, 1, size, this.fp);
      if (readCount < 0) {
        free(buf);
        return Err("Dosya okuma hatası");
      }
    }
    ptr_write_u8(buf, readCount, 0);
    return Ok(buf as string);
  }

  size(): i64 {
    if (this.closed || this.fp === null) {
      return -1;
    }
    let cur: i64 = ftell(this.fp);
    fseek(this.fp, 0, 2);
    let total: i64 = ftell(this.fp);
    if (cur >= 0) {
      fseek(this.fp, cur, 0);
    }
    return total;
  }

  close(): void {
    if (!this.closed && this.fp !== null) {
      fclose(this.fp);
      this.fp = null;
      this.closed = true;
    }
  }

  // RAII (`using`) otomatik temizlik metodu
  dispose(): void {
    this.close();
  }
}

export class File {
  static open(path: string, mode: string): Result<FileHandle, string> {
    let fp = fopen(path as pointer, mode as pointer);
    if (fp === null) {
      return Err("Dosya açılamadı");
    }
    return Ok(new FileHandle(fp));
  }

  static readText(path: string): Result<string, string> {
    let fp = fopen(path as pointer, "rb" as pointer);
    if (fp === null) {
      return Err("Dosya okunamadı");
    }
    // SEEK_END = 2
    fseek(fp, 0, 2);
    let size: i64 = ftell(fp);
    if (size < 0) {
      fclose(fp);
      return Err("Dosya boyutu okunamadı");
    }
    // SEEK_SET = 0
    fseek(fp, 0, 0);

    let buf: pointer = malloc(size + 1);
    if (buf === null) {
      fclose(fp);
      return Err("Bellek yetersiz");
    }
    let readCount: i64 = 0;
    if (size > 0) {
      readCount = fread(buf, 1, size, fp);
      if (readCount < 0) {
        free(buf);
        fclose(fp);
        return Err("Dosya okuma hatası");
      }
    }
    ptr_write_u8(buf, readCount, 0);
    fclose(fp);

    let text: string = buf as string;
    return Ok(text);
  }

  static writeText(path: string, content: string): Result<boolean, string> {
    let fp = fopen(path as pointer, "wb" as pointer);
    if (fp === null) {
      return Err("Dosya yazılamadı");
    }
    let len: i64 = content.length;
    if (len > 0) {
      let written: i64 = fwrite(content as pointer, 1, len, fp);
      if (written !== len) {
        fclose(fp);
        return Err("Dosyaya tam yazılamadı");
      }
    }
    fclose(fp);
    return Ok(true);
  }

  static fileSize(path: string): i64 {
    let fp = fopen(path as pointer, "rb" as pointer);
    if (fp === null) {
      return -1;
    }
    fseek(fp, 0, 2);
    let size: i64 = ftell(fp);
    fclose(fp);
    return size;
  }

  static mkdir(path: string): boolean {
    if (path.length === 0) return false;
    // 0755 = 493
    let res: i32 = mkdir(path as pointer, 493);
    return res === 0;
  }

  static exists(path: string): boolean {
    let fp = fopen(path as pointer, "rb" as pointer);
    if (fp === null) {
      return false;
    }
    fclose(fp);
    return true;
  }

  static remove(path: string): boolean {
    let res = remove(path as pointer);
    return res === 0;
  }
}
