import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendLineNotification } from '@/lib/line';
import { isAdminFromCookies } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const ALLOWED_STATUSES = new Set([
  'PENDING',
  'PAID_VERIFY',
  'PAY_AT_COURT',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
]);

function getBangkokDateStr(date = new Date()): string {
  const bkk = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(0, 10);
}

function getUtcDayBounds(dateInput: string | Date) {
  const dateStr =
    typeof dateInput === 'string'
      ? dateInput.slice(0, 10)
      : dateInput.toISOString().slice(0, 10);
  const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
  const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
  return { dateStr, startOfDay, endOfDay };
}

// 1. GET: ดึงข้อมูลการจอง (บังคับสิทธิ์แอดมินสำหรับข้อมูลสลิป/แดชบอร์ด และซ่อนเบอร์โทรสำหรับหน้าสาธารณะ)
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get('date');
    const statusParam = searchParams.get('status');
    const includeSlip = searchParams.get('includeSlip') === 'true';
    const forDashboard = searchParams.get('dashboard') === 'true';

    const isAdmin = await isAdminFromCookies();

    if ((includeSlip || forDashboard) && !isAdmin) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 1.1 โหมด Dashboard: ดึงเฉพาะวันนี้ (เวลาไทย) + รายการที่รอตรวจสลิป/รอโอน/ล็อกคอร์ท
    if (forDashboard) {
      const todayStr = searchParams.get('today') || getBangkokDateStr();
      const { startOfDay: startOfToday, endOfDay: endOfToday } = getUtcDayBounds(todayStr);

      const bookings = await prisma.booking.findMany({
        where: {
          OR: [
            { date: { gte: startOfToday, lte: endOfToday } },
            { status: { in: ['PAID_VERIFY', 'PENDING', 'PAY_AT_COURT'] } }
          ]
        },
        select: {
          id: true,
          customerName: true,
          phoneNumber: true,
          date: true,
          startTime: true,
          status: true,
          price: true,
          slipUrl: true,
          createdAt: true,
          courtId: true,
          court: {
            select: {
              id: true,
              name: true,
              type: true,
              price: true,
            }
          }
        },
        orderBy: { createdAt: 'desc' },
      });

      const optimized = bookings.map(b => {
        const isPending = b.status === 'PAID_VERIFY' || b.status === 'PENDING';
        return {
          ...b,
          slipUrl: isPending ? b.slipUrl : null
        };
      });

      return NextResponse.json(optimized);
    }

    const where: any = {};
    if (dateParam) {
      const { startOfDay, endOfDay } = getUtcDayBounds(dateParam);
      where.date = { gte: startOfDay, lte: endOfDay };
    }

    if (statusParam && statusParam !== 'all') {
      where.status = statusParam;
    }

    // กรณีทั่วไป: ตัด slipUrl ทิ้ง และหากไม่ใช่แอดมินให้ซ่อน phoneNumber เพื่อความปลอดภัย
    if (!includeSlip) {
      const bookings = await prisma.booking.findMany({
        where,
        select: {
          id: true,
          customerName: true,
          phoneNumber: isAdmin,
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
            }
          }
        },
        orderBy: { createdAt: 'desc' },
      });
      return NextResponse.json(bookings);
    }

    // กรณี Admin ที่ต้องการดูสลิป (includeSlip=true)
    const bookings = await prisma.booking.findMany({
      where,
      include: { court: true },
      orderBy: { createdAt: 'desc' },
      take: dateParam ? undefined : 150,
    });
    return NextResponse.json(bookings);
  } catch (error) {
    console.error("Fetch bookings error:", error);
    return NextResponse.json({ error: 'Error fetching bookings' }, { status: 500 });
  }
}

// 2. PATCH: แก้ไขข้อมูลและสถานะ (Admin เท่านั้น + ตรวจสอบเวลาชนกัน)
export async function PATCH(request: Request) {
  try {
    if (!(await isAdminFromCookies())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id, ids, status, date, startTime, courtId, slipUrl, price, customerName, phoneNumber } = await request.json();

    if (!id && (!Array.isArray(ids) || ids.length === 0)) {
      return NextResponse.json({ error: 'Missing Booking ID or IDs' }, { status: 400 });
    }

    if (status && !ALLOWED_STATUSES.has(String(status).toUpperCase())) {
      return NextResponse.json({ error: 'Invalid booking status' }, { status: 400 });
    }

    const normalizedStatus = status ? String(status).toUpperCase() : undefined;

    const dataToUpdate: any = {};
    if (normalizedStatus) dataToUpdate.status = normalizedStatus;
    if (date) {
      const parsedDate = new Date(date);
      if (Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
      }
      dataToUpdate.date = parsedDate;
    }
    if (startTime) dataToUpdate.startTime = String(startTime).trim();
    if (courtId) dataToUpdate.courtId = parseInt(courtId, 10);
    if (slipUrl !== undefined) dataToUpdate.slipUrl = slipUrl;
    if (price !== undefined) {
      const numPrice = Number(price);
      if (Number.isNaN(numPrice) || numPrice < 0) {
        return NextResponse.json({ error: 'Invalid price' }, { status: 400 });
      }
      dataToUpdate.price = numPrice;
    }
    if (customerName !== undefined) {
      const cleanName = String(customerName).trim();
      if (!cleanName) {
        return NextResponse.json({ error: 'Customer name cannot be empty' }, { status: 400 });
      }
      dataToUpdate.customerName = cleanName;
    }
    if (phoneNumber !== undefined) {
      dataToUpdate.phoneNumber = String(phoneNumber).trim() || '-';
    }

    // อัปเดตแบบกลุ่มรวดเดียว (Batch Update)
    if (Array.isArray(ids) && ids.length > 0) {
      const result = await prisma.booking.updateMany({
        where: { id: { in: ids } },
        data: dataToUpdate,
      });
      return NextResponse.json({ success: true, count: result.count });
    }

    // อัปเดตรายการเดี่ยวพร้อมตรวจสอบจองซ้อนฝั่ง Server
    const existing = await prisma.booking.findUnique({ where: { id: String(id) } });
    if (!existing) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const nextCourtId = dataToUpdate.courtId ?? existing.courtId;
    const nextDate = dataToUpdate.date ?? existing.date;
    const nextStartTime = dataToUpdate.startTime ?? existing.startTime;
    const nextStatus = dataToUpdate.status ?? existing.status.toUpperCase();

    if (!['REJECTED', 'CANCELLED'].includes(nextStatus)) {
      const { startOfDay, endOfDay } = getUtcDayBounds(nextDate);
      const conflict = await prisma.booking.findFirst({
        where: {
          id: { not: String(id) },
          courtId: nextCourtId,
          date: { gte: startOfDay, lte: endOfDay },
          startTime: nextStartTime,
          status: { notIn: ['rejected', 'cancelled', 'REJECTED', 'CANCELLED'] },
        },
        include: { court: true },
      });

      if (conflict) {
        const courtName = conflict.court?.name?.replace('COURT', 'สนาม') || `สนาม ${nextCourtId}`;
        return NextResponse.json(
          { error: `ไม่สามารถแก้ไขได้: ${courtName} (${nextStartTime}) มีรายการจองอื่นอยู่แล้ว` },
          { status: 409 }
        );
      }
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: String(id) },
      data: dataToUpdate,
    });

    return NextResponse.json(updatedBooking);
  } catch (error) {
    console.error("Update Error:", error);
    return NextResponse.json({ error: 'Update Failed' }, { status: 500 });
  }
}

// 3. POST: สร้างการจองใหม่ (ตรวจสิทธิ์แอดมิน, ปิดปรับปรุง และกันจองซ้อนภายใน Transaction)
export async function POST(request: Request) {
  try {
    const isAdmin = await isAdminFromCookies();
    const body = await request.json();

    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    if (!customerName) {
      return NextResponse.json({ error: 'กรุณากรอกชื่อลูกค้า' }, { status: 400 });
    }

    const rawPhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const phoneDigits = rawPhone.replace(/\D/g, '');
    if (!isAdmin && phoneDigits.length < 9) {
      return NextResponse.json({ error: 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (อย่างน้อย 9 หลัก)' }, { status: 400 });
    }
    const phoneNumber = rawPhone || '-';

    if (!body.date || typeof body.date !== 'string') {
      return NextResponse.json({ error: 'กรุณาเลือกวันที่จอง' }, { status: 400 });
    }

    const { dateStr, startOfDay, endOfDay } = getUtcDayBounds(body.date);
    const parsedBookingDate = new Date(`${dateStr}T00:00:00.000Z`);
    if (Number.isNaN(parsedBookingDate.getTime())) {
      return NextResponse.json({ error: 'รูปแบบวันที่ไม่ถูกต้อง' }, { status: 400 });
    }

    type SlotItem = {
      courtId: number | string;
      startTime: string;
      price: number | string;
      slipUrl?: string | null;
      status?: string;
    };

    let items: SlotItem[] = [];
    if (Array.isArray(body.slots) && body.slots.length > 0) {
      items = body.slots;
    } else if (body.courtId && body.startTime) {
      items = [{
        courtId: body.courtId,
        startTime: body.startTime,
        price: body.price ?? 0,
        slipUrl: body.slipUrl,
        status: body.status,
      }];
    } else {
      return NextResponse.json({ error: 'Missing booking details' }, { status: 400 });
    }

    // ป้องกันการส่งช่องเวลาซ้ำกันเองใน Request เดียว
    const uniqueSlotKeys = new Set<string>();
    for (const slot of items) {
      const key = `${Number(slot.courtId)}_${String(slot.startTime).trim()}`;
      if (uniqueSlotKeys.has(key)) {
        return NextResponse.json({ error: 'มีช่วงเวลาซ้ำกันในรายการที่เลือก' }, { status: 400 });
      }
      uniqueSlotKeys.add(key);
    }

    // 3.1 หาข้อมูลสนามและวันปิดปรับปรุงทั้งหมดที่เกี่ยวข้อง
    const courtIds = Array.from(new Set(items.map(i => Number(i.courtId))));
    const courts = await prisma.court.findMany({
      where: { id: { in: courtIds } },
      include: { closures: true },
    });
    const courtMap = new Map(courts.map(c => [c.id, c]));

    for (const cId of courtIds) {
      const court = courtMap.get(cId);
      if (!court) {
        return NextResponse.json({ error: `ไม่พบข้อมูลสนาม ID ${cId}` }, { status: 400 });
      }

      const isClosedOnDate = court.closures.some(cl => {
        const start = cl.startDate.toISOString().slice(0, 10);
        const end = cl.endDate.toISOString().slice(0, 10);
        return dateStr >= start && dateStr <= end;
      });

      if (isClosedOnDate) {
        const courtName = court.name.replace('COURT', 'สนาม');
        return NextResponse.json(
          { error: `${courtName} ปิดปรับปรุงในวันที่เลือก ไม่สามารถจองได้` },
          { status: 409 }
        );
      }
    }

    // 3.2 ตรวจสอบสิทธิ์ราคาและสถานะ (ลูกค้าทั่วไปบังคับใช้ราคาจาก DB และสถานะ PENDING เท่านั้น)
    const normalizedItems = items.map(slot => {
      const cId = Number(slot.courtId);
      const court = courtMap.get(cId)!;
      const requestedStatus = String(slot.status || body.status || 'PENDING').toUpperCase();
      const safeStatus = isAdmin && ALLOWED_STATUSES.has(requestedStatus) ? requestedStatus : 'PENDING';
      const safePrice = isAdmin && Number(slot.price) >= 0 ? Number(slot.price) : court.price;
      const safeSlipUrl = isAdmin ? (slot.slipUrl || body.slipUrl || null) : null;

      return {
        courtId: cId,
        startTime: String(slot.startTime).trim(),
        price: safePrice,
        status: safeStatus,
        slipUrl: safeSlipUrl,
      };
    });

    // 3.3 ตรวจสอบจองซ้อน + บันทึกลง Database ภายใน Interactive Transaction
    const txResult = await prisma.$transaction(async (tx) => {
      const conflictingBooking = await tx.booking.findFirst({
        where: {
          date: { gte: startOfDay, lte: endOfDay },
          status: { notIn: ['rejected', 'cancelled', 'REJECTED', 'CANCELLED'] },
          OR: normalizedItems.map(slot => ({
            courtId: slot.courtId,
            startTime: slot.startTime,
          })),
        },
        include: { court: true },
      });

      if (conflictingBooking) {
        return { conflict: conflictingBooking, bookings: null };
      }

      const created = [];
      for (const slot of normalizedItems) {
        const record = await tx.booking.create({
          data: {
            customerName,
            phoneNumber,
            date: parsedBookingDate,
            startTime: slot.startTime,
            price: slot.price,
            slipUrl: slot.slipUrl,
            status: slot.status,
            courtId: slot.courtId,
          },
          include: { court: true },
        });
        created.push(record);
      }

      return { conflict: null, bookings: created };
    });

    if (txResult.conflict || !txResult.bookings) {
      const conf = txResult.conflict!;
      const courtName = conf.court?.name?.replace('COURT', 'สนาม') || `สนาม ${conf.courtId}`;
      return NextResponse.json(
        { error: `เสียใจด้วย! ${courtName} (${conf.startTime}) ถูกจองตัดหน้าไปแล้ว` },
        { status: 409 }
      );
    }

    const newBookings = txResult.bookings;
    const shouldNotify = !isAdmin || body.notify !== false;

    // 3.4 ส่ง LINE Messaging API เพียง 1 ครั้ง รวมทุกรายการ
    if (shouldNotify) {
      const dateForDisplay = `${dateStr}T00:00:00`;
      const formattedDate = new Date(dateForDisplay).toLocaleDateString('th-TH', {
        year: 'numeric', month: 'long', day: 'numeric'
      });

      const totalPrice = normalizedItems.reduce((sum, item) => sum + item.price, 0);
      const primaryStatus = normalizedItems[0]?.status || 'PENDING';

      // จัดกลุ่มช่วงเวลาตามสนามเพื่อแสดงผลใน Flex Message
      const courtSlotMap = new Map<string, string[]>();
      normalizedItems.forEach(slot => {
        const c = courtMap.get(slot.courtId);
        const courtName = c ? c.name.replace('COURT', 'สนาม') : `สนาม ${slot.courtId}`;
        if (!courtSlotMap.has(courtName)) {
          courtSlotMap.set(courtName, []);
        }
        courtSlotMap.get(courtName)!.push(slot.startTime);
      });

      const bookingItemContents: any[] = [];
      courtSlotMap.forEach((times, courtName) => {
        bookingItemContents.push({
          type: "box",
          layout: "baseline",
          contents: [
            { type: "text", text: courtName, color: "#64748b", size: "sm", weight: "bold", flex: 2 },
            { type: "text", text: times.join(', ') + " น.", wrap: true, color: "#1e293b", size: "sm", flex: 5 }
          ]
        });
      });

      const flexMessage = {
        type: "bubble",
        hero: {
          type: "image",
          url: "https://i.pinimg.com/736x/16/c2/4f/16c24ff98518a954ee4a7058e9de91c4.jpg",
          size: "full",
          aspectRatio: "20:13",
          aspectMode: "cover"
        },
        body: {
          type: "box",
          layout: "vertical",
          contents: [
            {
              type: "text",
              text: primaryStatus === 'PAY_AT_COURT'
                ? "จองล็อกคอร์ท (จ่ายหน้าสนาม)"
                : primaryStatus === 'APPROVED'
                  ? "รายการจองใหม่ (อนุมัติแล้ว)"
                  : "รายการจองใหม่!",
              weight: "bold",
              size: "xl",
              color: "#1DB446"
            },
            {
              type: "box",
              layout: "vertical",
              margin: "lg",
              spacing: "sm",
              contents: [
                {
                  type: "box",
                  layout: "baseline",
                  contents: [
                    { type: "text", text: "ลูกค้า", color: "#aaaaaa", size: "sm", flex: 2 },
                    { type: "text", text: customerName, wrap: true, color: "#333333", weight: "bold", size: "sm", flex: 5 }
                  ]
                },
                {
                  type: "box",
                  layout: "baseline",
                  contents: [
                    { type: "text", text: "เบอร์โทร", color: "#aaaaaa", size: "sm", flex: 2 },
                    { type: "text", text: phoneNumber, wrap: true, color: "#333333", size: "sm", flex: 5 }
                  ]
                },
                {
                  type: "box",
                  layout: "baseline",
                  contents: [
                    { type: "text", text: "วันที่", color: "#aaaaaa", size: "sm", flex: 2 },
                    { type: "text", text: formattedDate, wrap: true, color: "#333333", size: "sm", flex: 5 }
                  ]
                },
                {
                  type: "separator",
                  margin: "md"
                },
                {
                  type: "box",
                  layout: "vertical",
                  margin: "md",
                  spacing: "xs",
                  contents: bookingItemContents
                },
                {
                  type: "separator",
                  margin: "md"
                },
                {
                  type: "box",
                  layout: "baseline",
                  margin: "md",
                  contents: [
                    { type: "text", text: `ราคารวม (${normalizedItems.length} รายการ)`, color: "#64748b", size: "sm", flex: 3 },
                    { type: "text", text: `${totalPrice.toLocaleString()} บาท`, weight: "bold", color: "#2563eb", size: "md", align: "end", flex: 4 }
                  ]
                }
              ]
            }
          ]
        },
        footer: {
          type: "box",
          layout: "vertical",
          spacing: "sm",
          contents: [
            {
              type: "button",
              style: "primary",
              height: "sm",
              action: {
                type: "uri",
                label: "ตรวจสอบในระบบ",
                uri: "https://santiphap-badminton.vercel.app/admin"
              }
            }
          ]
        }
      };

      sendLineNotification(`มีรายการจองใหม่จากคุณ ${customerName} (${normalizedItems.length} รายการ)`, flexMessage);
    }

    // ถ้าเรียกแบบเดิม (1 รายการ) ให้ return ตัวแรกเพื่อ backward compatibility
    if (!Array.isArray(body.slots)) {
      return NextResponse.json(newBookings[0]);
    }

    // ถ้าเรียกแบบ batch (slots)
    return NextResponse.json({
      success: true,
      id: newBookings[0].id,
      ids: newBookings.map(b => b.id),
      bookings: newBookings
    });

  } catch (error) {
    console.error("Booking Error:", error);
    return NextResponse.json({ error: 'Error creating booking' }, { status: 500 });
  }
}

// 4. DELETE: ลบรายการจอง (Admin เท่านั้น - รองรับทั้งเดี่ยว id และกลุ่ม ids)
export async function DELETE(request: Request) {
  try {
    if (!(await isAdminFromCookies())) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id, ids, mode } = await request.json();

    if (mode === 'ALL') {
      await prisma.booking.deleteMany({}); 
      return NextResponse.json({ message: 'Deleted all bookings' });
    } 
    else if (Array.isArray(ids) && ids.length > 0) {
      const result = await prisma.booking.deleteMany({
        where: { id: { in: ids } },
      });
      return NextResponse.json({ message: 'Deleted multiple successfully', count: result.count });
    }
    else if (id) {
      await prisma.booking.delete({
        where: { id: String(id) },
      });
      return NextResponse.json({ message: 'Deleted successfully' });
    }

    return NextResponse.json({ error: 'Missing ID, IDs or Mode' }, { status: 400 });
  } catch (error) {
    console.error("Delete Error:", error);
    return NextResponse.json({ error: 'Failed to delete' }, { status: 500 });
  }
}