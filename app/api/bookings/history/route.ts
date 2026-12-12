import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const phone = searchParams.get('phone');

    if (!phone) {
      return NextResponse.json([]);
    }

    const trimmedPhone = phone.trim();
    const cleanPhone = trimmedPhone.replace(/\D/g, '');

    // ต้องกรอกเบอร์ครบอย่างน้อย 9 หลัก เพื่อป้องกันการค้นหาด้วยเลขตัวเดียวแล้วได้ข้อมูลผู้อื่นทั้งหมด
    if (cleanPhone.length < 9) {
      return NextResponse.json([]);
    }

    const dashedMobile =
      cleanPhone.length === 10
        ? `${cleanPhone.slice(0, 3)}-${cleanPhone.slice(3, 6)}-${cleanPhone.slice(6)}`
        : null;
    const dashedLandline =
      cleanPhone.length === 9
        ? `${cleanPhone.slice(0, 2)}-${cleanPhone.slice(2, 5)}-${cleanPhone.slice(5)}`
        : null;

    const phoneVariants = Array.from(
      new Set(
        [cleanPhone, trimmedPhone, dashedMobile, dashedLandline].filter(
          (v): v is string => Boolean(v)
        )
      )
    );

    const bookings = await prisma.booking.findMany({
      where: {
        OR: phoneVariants.map((p) => ({ phoneNumber: p })),
      },
      select: {
        id: true,
        customerName: true,
        phoneNumber: true,
        date: true,
        startTime: true,
        status: true,
        price: true,
        createdAt: true,
        courtId: true,
        court: {
          select: {
            id: true,
            name: true,
            type: true,
            price: true,
          },
        },
      },
      orderBy: {
        date: 'desc',
      },
      take: 100,
    });

    return NextResponse.json(bookings);
  } catch (error) {
    console.error('Error fetching history:', error);
    return NextResponse.json({ error: 'Error fetching history' }, { status: 500 });
  }
}
