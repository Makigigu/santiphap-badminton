import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isAdminFromCookies, timingSafeStringEqual } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function isAuthorizedRequest(request: Request): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get('authorization');
  if (cronSecret && authHeader) {
    const expected = `Bearer ${cronSecret}`;
    if (timingSafeStringEqual(authHeader, expected)) {
      return true;
    }
  }
  return isAdminFromCookies();
}

async function performCleanup() {
  // กำหนดเวลา Deadline คือ 30 นาทีที่แล้ว
  const deadline = new Date(Date.now() - 30 * 60 * 1000);

  // ลบรายการที่ยังค้างสถานะ 'PENDING' หรือ 'pending' และสร้างไว้นานกว่า 30 นาที
  const result = await prisma.booking.deleteMany({
    where: {
      status: { in: ['PENDING', 'pending'] },
      createdAt: {
        lt: deadline,
      },
    },
  });

  return {
    success: true,
    message: `ล้างรายการขยะเรียบร้อย (${result.count} รายการ)`,
    deletedCount: result.count,
  };
}

export async function GET(request: Request) {
  try {
    if (!(await isAuthorizedRequest(request))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const data = await performCleanup();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Cron cleanup error:', error);
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    if (!(await isAuthorizedRequest(request))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const data = await performCleanup();
    return NextResponse.json(data);
  } catch (error) {
    console.error('Cron cleanup error:', error);
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 });
  }
}
