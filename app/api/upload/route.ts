import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

export const dynamic = 'force-dynamic';

const MAX_INLINE_DATA_URL_BYTES = 44 * 1024; // Fits safely inside MySQL TEXT (65,535 bytes) after base64 expansion

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'ไม่พบไฟล์รูปภาพที่อัปโหลด' }, { status: 400 });
    }

    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WEBP, GIF)' }, { status: 400 });
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'ขนาดไฟล์เกิน 10MB กรุณาเลือกไฟล์ที่เล็กลง' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const cleanExt = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext) ? ext : 'jpg';
    const filename = `site_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${cleanExt}`;

    try {
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await mkdir(uploadDir, { recursive: true });
      const filePath = path.join(uploadDir, filename);
      await writeFile(filePath, buffer);
      return NextResponse.json({ success: true, url: `/uploads/${filename}` });
    } catch (fsError: unknown) {
      const errCode = (fsError as NodeJS.ErrnoException)?.code;
      const isReadOnlyFs = errCode === 'EROFS' || errCode === 'EACCES' || errCode === 'EPERM';
      if (!isReadOnlyFs) {
        throw fsError;
      }

      // Serverless host (e.g. Vercel): fall back to base64 Data URL if compact enough for DB TEXT column
      if (buffer.byteLength <= MAX_INLINE_DATA_URL_BYTES) {
        const mime = file.type || 'image/jpeg';
        const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
        return NextResponse.json({ success: true, url: dataUrl, inline: true });
      }

      return NextResponse.json(
        {
          code: 'READONLY_FS_SIZE_LIMIT',
          error: 'โฮสต์นี้ไม่อนุญาตให้เขียนไฟล์ลงดิสก์โดยตรง กรุณาบีบอัดรูปให้เล็กกว่า 44KB หรือวางลิงก์รูปภาพ URL',
        },
        { status: 422 }
      );
    }
  } catch (error) {
    console.error('File upload error:', error);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาดในการบันทึกรูปภาพ' }, { status: 500 });
  }
}
