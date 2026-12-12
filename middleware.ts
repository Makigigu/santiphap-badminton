import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ADMIN_COOKIE_NAME, verifyAdminToken } from '@/lib/auth';

export async function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const token = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const isAdmin = await verifyAdminToken(token);

  // 1. ป้องกันหน้าเพจ /admin ทั้งหมด
  if (pathname.startsWith('/admin')) {
    if (isAdmin) {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL('/login', req.url));
  }

  // 2. ป้องกัน API ฝั่งหลังบ้าน (Admin Operations Guard)
  const method = req.method.toUpperCase();

  // /api/cron/cleanup ใช้ CRON_SECRET หรือ Admin session ตรวจสอบภายใน route
  if (pathname === '/api/cron/cleanup') {
    return NextResponse.next();
  }

  // /api/bookings/payment เป็น endpoint สำหรับลูกค้าส่งสลิปหรือยกเลิกคิว PENDING ของตนเอง
  if (pathname === '/api/bookings/payment') {
    return NextResponse.next();
  }

  const isSensitiveBookingGet =
    pathname === '/api/bookings' &&
    method === 'GET' &&
    (searchParams.get('includeSlip') === 'true' || searchParams.get('dashboard') === 'true');

  if (
    pathname.startsWith('/api/revenue') ||
    pathname.startsWith('/api/upload') ||
    pathname.startsWith('/api/bookings/cleanup') ||
    isSensitiveBookingGet ||
    (pathname.startsWith('/api/settings') && method !== 'GET') ||
    (pathname.startsWith('/api/courts') && method !== 'GET') ||
    (pathname.startsWith('/api/rules') && method !== 'GET') ||
    (pathname.startsWith('/api/closures') && method !== 'GET') ||
    (pathname === '/api/bookings' && (method === 'PATCH' || method === 'DELETE'))
  ) {
    if (!isAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: จำเป็นต้องเข้าสู่ระบบแอดมินก่อนดำเนินการ' },
        { status: 401 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/api/:path*'],
};
