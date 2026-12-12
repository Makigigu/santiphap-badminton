import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ADMIN_COOKIE_NAME, createAdminToken, timingSafeStringEqual } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return NextResponse.json(
        { error: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน' },
        { status: 400 }
      );
    }

    const cleanUsername = String(username).trim();
    const cleanPassword = String(password).trim();

    // 1. ตรวจสอบกับ Environment Variables (เฉพาะเมื่อกำหนดค่าไว้ครบถ้วน)
    const envUser = process.env.ADMIN_USER?.trim();
    const envPass = process.env.ADMIN_PASSWORD?.trim();

    let isAuthenticated = Boolean(
      envUser &&
      envPass &&
      timingSafeStringEqual(cleanUsername, envUser) &&
      timingSafeStringEqual(cleanPassword, envPass)
    );

    // 2. ถ้ายังไม่ผ่าน ให้ตรวจสอบกับฐานข้อมูลตาราง Admin
    if (!isAuthenticated) {
      const adminRecord = await prisma.admin.findUnique({
        where: { username: cleanUsername },
      });

      if (adminRecord && timingSafeStringEqual(adminRecord.password, cleanPassword)) {
        isAuthenticated = true;
      }
    }

    if (!isAuthenticated) {
      return NextResponse.json(
        { error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    const token = await createAdminToken();

    // สร้าง Response พร้อมตั้ง Cookie แบบ HttpOnly และเซ็นกำกับด้วย HMAC
    const response = NextResponse.json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ',
    });

    const isHttps =
      request.headers.get('x-forwarded-proto') === 'https' ||
      request.url.startsWith('https://');

    response.cookies.set({
      name: ADMIN_COOKIE_NAME,
      value: token,
      path: '/',
      maxAge: 86400, // 1 วัน
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
    });

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ' },
      { status: 500 }
    );
  }
}
