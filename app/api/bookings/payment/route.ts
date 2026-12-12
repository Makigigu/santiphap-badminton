import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action, ids, slipUrl } = body;

    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50) {
      return NextResponse.json(
        { error: 'ข้อมูลรายการจองไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const cleanIds = ids
      .map((id) => (typeof id === 'string' ? id.trim() : String(id)))
      .filter((id) => id.length > 0);

    if (cleanIds.length === 0) {
      return NextResponse.json(
        { error: 'ไม่พบรหัสการจอง' },
        { status: 400 }
      );
    }

    if (action === 'submit_slip') {
      if (typeof slipUrl !== 'string' || !slipUrl.trim()) {
        return NextResponse.json(
          { error: 'กรุณาแนบหลักฐานการโอนเงิน (สลิป)' },
          { status: 400 }
        );
      }

      const cleanSlip = slipUrl.trim();
      const isValidImage =
        cleanSlip.startsWith('data:image/') ||
        cleanSlip.startsWith('https://') ||
        cleanSlip.startsWith('/');

      if (!isValidImage) {
        return NextResponse.json(
          { error: 'รูปแบบไฟล์สลิปไม่ถูกต้อง' },
          { status: 400 }
        );
      }

      // Limit base64/URL payload size (~5MB)
      if (cleanSlip.length > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'ขนาดรูปสลิปใหญ่เกินไป กรุณาลองใหม่อีกครั้ง' },
          { status: 400 }
        );
      }

      const result = await prisma.booking.updateMany({
        where: {
          id: { in: cleanIds },
          status: { in: ['PENDING', 'pending'] },
        },
        data: {
          slipUrl: cleanSlip,
          status: 'PAID_VERIFY',
        },
      });

      if (result.count === 0) {
        return NextResponse.json(
          { error: 'รายการจองนี้หมดเวลา ถูกยกเลิก หรือแจ้งชำระเงินไปแล้ว กรุณาตรวจสอบสถานะหรือจองใหม่' },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        count: result.count,
      });
    }

    if (action === 'cancel_expired') {
      const result = await prisma.booking.updateMany({
        where: {
          id: { in: cleanIds },
          status: { in: ['PENDING', 'pending'] },
        },
        data: {
          status: 'CANCELLED',
        },
      });

      return NextResponse.json({
        success: true,
        count: result.count,
      });
    }

    return NextResponse.json(
      { error: 'Unsupported payment action' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Customer payment error:', error);
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการอัปเดตการชำระเงิน' },
      { status: 500 }
    );
  }
}
