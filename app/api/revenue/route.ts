import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const THAI_MONTH_NAMES = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

function getBangkokNowParts() {
  const bkk = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return {
    year: bkk.getUTCFullYear(),
    month: bkk.getUTCMonth(),
  };
}

function getUtcMonthBounds(year: number, monthIndex: number) {
  const startDate = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const endDate = new Date(Date.UTC(year, monthIndex + 1, 0, 23, 59, 59, 999));
  const daysCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return { startDate, endDate, daysCount };
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period'); // 'daily' | 'monthly' | 'yearly'
    const dateParam = searchParams.get('date');
    const yearParam = searchParams.get('year');
    const monthParam = searchParams.get('month');

    const bkkNow = getBangkokNowParts();

    // 1. โหมดกราฟรายได้ (Chart Analytics Mode)
    if (period) {
      const targetYear = yearParam ? parseInt(yearParam, 10) : bkkNow.year;
      const targetMonth = monthParam !== null ? parseInt(monthParam, 10) : bkkNow.month; // 0-indexed

      const validStatuses = ['APPROVED', 'COMPLETED', 'approved', 'completed'];

      // 1.1 รายวัน (Daily): แสดงรายได้ทุกวันในเดือนที่เลือก
      if (period === 'daily') {
        const { startDate, endDate, daysCount } = getUtcMonthBounds(targetYear, targetMonth);

        const bookings = await prisma.booking.findMany({
          where: {
            date: { gte: startDate, lte: endDate },
            status: { in: validStatuses }
          },
          select: { date: true, price: true }
        });

        const dayMap: { [key: number]: { revenue: number, count: number } } = {};
        for (let i = 1; i <= daysCount; i++) {
          dayMap[i] = { revenue: 0, count: 0 };
        }

        bookings.forEach(b => {
          const d = new Date(b.date).getUTCDate();
          if (dayMap[d]) {
            dayMap[d].revenue += b.price;
            dayMap[d].count += 1;
          }
        });

        const data = Object.keys(dayMap).map(dayStr => {
          const dayNum = parseInt(dayStr, 10);
          return {
            name: `${dayNum}`,
            label: `${dayNum} ${THAI_MONTH_NAMES[targetMonth]}`,
            revenue: dayMap[dayNum].revenue,
            count: dayMap[dayNum].count
          };
        });

        const totalRevenue = data.reduce((sum, item) => sum + item.revenue, 0);
        const totalBookings = data.reduce((sum, item) => sum + item.count, 0);
        const activeDays = data.filter(d => d.revenue > 0).length;

        return NextResponse.json({
          period: 'daily',
          year: targetYear,
          month: targetMonth,
          monthLabel: `${THAI_MONTH_NAMES[targetMonth]} ${targetYear + 543}`,
          totalRevenue,
          totalBookings,
          averageRevenue: activeDays > 0 ? Math.round(totalRevenue / activeDays) : 0,
          data
        });
      }

      // 1.2 รายเดือน (Monthly): แสดงรายได้ 12 เดือนของปีที่เลือก
      if (period === 'monthly') {
        const startDate = new Date(Date.UTC(targetYear, 0, 1, 0, 0, 0, 0));
        const endDate = new Date(Date.UTC(targetYear, 11, 31, 23, 59, 59, 999));

        const bookings = await prisma.booking.findMany({
          where: {
            date: { gte: startDate, lte: endDate },
            status: { in: validStatuses }
          },
          select: { date: true, price: true }
        });

        const monthMap: { [key: number]: { revenue: number, count: number } } = {};
        for (let m = 0; m < 12; m++) {
          monthMap[m] = { revenue: 0, count: 0 };
        }

        bookings.forEach(b => {
          const m = new Date(b.date).getUTCMonth();
          if (monthMap[m]) {
            monthMap[m].revenue += b.price;
            monthMap[m].count += 1;
          }
        });

        const data = Object.keys(monthMap).map(mStr => {
          const mNum = parseInt(mStr, 10);
          return {
            name: THAI_MONTH_NAMES[mNum],
            label: `${THAI_MONTH_NAMES[mNum]} ${targetYear + 543}`,
            revenue: monthMap[mNum].revenue,
            count: monthMap[mNum].count
          };
        });

        const totalRevenue = data.reduce((sum, item) => sum + item.revenue, 0);
        const totalBookings = data.reduce((sum, item) => sum + item.count, 0);
        const activeMonths = data.filter(m => m.revenue > 0).length;

        return NextResponse.json({
          period: 'monthly',
          year: targetYear,
          yearLabel: `${targetYear + 543}`,
          totalRevenue,
          totalBookings,
          averageRevenue: activeMonths > 0 ? Math.round(totalRevenue / activeMonths) : 0,
          data
        });
      }

      // 1.3 รายปี (Yearly): แสดงรายได้ย้อนหลังและล่วงหน้ารวม 5 ปี
      if (period === 'yearly') {
        const startYearNum = targetYear - 2;
        const endYearNum = targetYear + 2;
        const startDate = new Date(Date.UTC(startYearNum, 0, 1, 0, 0, 0, 0));
        const endDate = new Date(Date.UTC(endYearNum, 11, 31, 23, 59, 59, 999));

        const bookings = await prisma.booking.findMany({
          where: {
            date: { gte: startDate, lte: endDate },
            status: { in: validStatuses }
          },
          select: { date: true, price: true }
        });

        const yearMap: { [key: number]: { revenue: number, count: number } } = {};
        for (let y = startYearNum; y <= endYearNum; y++) {
          yearMap[y] = { revenue: 0, count: 0 };
        }

        bookings.forEach(b => {
          const y = new Date(b.date).getUTCFullYear();
          if (yearMap[y] !== undefined) {
            yearMap[y].revenue += b.price;
            yearMap[y].count += 1;
          }
        });

        const data = Object.keys(yearMap).map(yStr => {
          const yNum = parseInt(yStr, 10);
          return {
            name: `${yNum + 543}`,
            label: `ปี พ.ศ. ${yNum + 543}`,
            revenue: yearMap[yNum].revenue,
            count: yearMap[yNum].count
          };
        });

        const totalRevenue = data.reduce((sum, item) => sum + item.revenue, 0);
        const totalBookings = data.reduce((sum, item) => sum + item.count, 0);

        return NextResponse.json({
          period: 'yearly',
          totalRevenue,
          totalBookings,
          data
        });
      }
    }

    // 2. โหมดรายงานประจำเดือน (Report)
    let reportYear = bkkNow.year;
    let reportMonth = bkkNow.month;
    if (dateParam) {
      const parsed = new Date(dateParam);
      if (!Number.isNaN(parsed.getTime())) {
        reportYear = parsed.getUTCFullYear();
        reportMonth = parsed.getUTCMonth();
      }
    }
    const { startDate, endDate } = getUtcMonthBounds(reportYear, reportMonth);

    const bookings = await prisma.booking.findMany({
      where: {
        date: {
          gte: startDate,
          lte: endDate,
        },
        status: {
          in: ['APPROVED', 'COMPLETED', 'approved', 'completed']
        }
      },
      orderBy: {
        date: 'asc',
      }
    });

    return NextResponse.json(bookings);
  } catch (error) {
    console.error("Revenue API error:", error);
    return NextResponse.json({ error: 'Failed to fetch revenue' }, { status: 500 });
  }
}
