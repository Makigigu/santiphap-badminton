'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { format, parseISO, addDays } from 'date-fns';
import { th } from 'date-fns/locale';

// Types
type CourtClosure = {
  id: number;
  startDate: string;
  endDate: string;
};

type Court = {
  id: number;
  name: string;
  type: string;
  price: number;
  closures?: CourtClosure[];
};

type Booking = {
  id: string;
  customerName: string;
  phoneNumber: string;
  date: string;
  startTime: string;
  status: string;
  price: number;
  slipUrl: string | null;
  createdAt: string;
  courtId?: number;
  court: { id: number; name: string; type: string; price?: number };
};

type GroupedBooking = Booking & {
  ids: string[];
  totalPrice: number;
  timeSlots: string[];
};

const statusLabels: { [key: string]: string } = {
  all: 'ทั้งหมด',
  PAY_AT_COURT: 'ล็อกคอร์ท (จ่ายหน้าสนาม)',
  PENDING: 'รอชำระเงิน',
  PAID_VERIFY: 'รอตรวจสอบสลิป',
  APPROVED: 'อนุมัติแล้ว',
  REJECTED: 'ปฏิเสธ',
  CANCELLED: 'ยกเลิก'
};

const timeSlots = [
  "08:00-09:00", "09:00-10:00", "10:00-11:00",
  "11:00-12:00", "12:00-13:00", "13:00-14:00", "14:00-15:00",
  "15:00-16:00", "16:00-17:00", "17:00-18:00", "18:00-19:00",
  "19:00-20:00", "20:00-21:00", "21:00-22:00"
];

const getLocalTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const normalizeSlotTime = (t: string) => t.replace(' น.', '').trim();

export default function BookingsPage() {
  // Active Tab: 'schedule' (ตารางจองสนามให้ลูกค้า) | 'list' (ประวัติการจองทั้งหมด)
  const [activeTab, setActiveTab] = useState<'schedule' | 'list'>('schedule');

  // Shared Courts
  const [courts, setCourts] = useState<Court[]>([]);

  // --- List Tab States ---
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDate, setFilterDate] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [loading, setLoading] = useState(true);

  // --- Schedule Grid Tab States ---
  const [gridDate, setGridDate] = useState<string>(getLocalTodayStr);
  const [gridFilterCourtId, setGridFilterCourtId] = useState<string>('all');
  const [scheduleBookings, setScheduleBookings] = useState<Booking[]>([]);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [selectedSlots, setSelectedSlots] = useState<{ courtId: number; timeIndex: number }[]>([]);

  // --- Create Booking Modal States ---
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    customerName: '',
    phoneNumber: '',
    status: 'PAY_AT_COURT' as 'PAY_AT_COURT' | 'APPROVED',
    customPrice: '',
    notifyLine: true,
  });

  // --- Edit Modal States ---
  const [editingGroup, setEditingGroup] = useState<GroupedBooking | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [editDateBookings, setEditDateBookings] = useState<Booking[]>([]);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [editForm, setEditForm] = useState({
    customerName: '',
    phoneNumber: '',
    date: '',
    courtId: 0,
    status: '',
    selectedTimes: [] as string[],
    customPrice: '0',
    priceEdited: false
  });

  const fetchCourts = useCallback(async () => {
    try {
      const res = await fetch('/api/courts', { cache: 'no-store' });
      if (res.ok) setCourts(await res.json());
    } catch (error) {
      console.error(error);
    }
  }, []);

  const fetchListData = useCallback(async (targetDate = filterDate, targetStatus = filterStatus) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (targetDate) params.append('date', targetDate);
      if (targetStatus && targetStatus !== 'all') params.append('status', targetStatus);
      params.append('includeSlip', 'true');
      params.append('t', Date.now().toString());

      const res = await fetch(`/api/bookings?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) setBookings(await res.json());
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, [filterDate, filterStatus]);

  const fetchScheduleData = useCallback(async (targetDate = gridDate) => {
    if (!targetDate) return;
    setScheduleLoading(true);
    try {
      const params = new URLSearchParams({
        date: targetDate,
        includeSlip: 'true',
        t: Date.now().toString(),
      });
      const res = await fetch(`/api/bookings?${params.toString()}`, { cache: 'no-store' });
      if (res.ok) setScheduleBookings(await res.json());
    } catch (error) {
      console.error(error);
    } finally {
      setScheduleLoading(false);
    }
  }, [gridDate]);

  useEffect(() => {
    const today = getLocalTodayStr();
    setFilterDate(today);
    fetchCourts();
    fetchListData(today, 'all');
  }, []);

  useEffect(() => {
    setSelectedSlots([]);
    fetchScheduleData(gridDate);
  }, [gridDate, fetchScheduleData]);

  // Fetch accurate availability for Edit Modal whenever modal is open or date changes
  useEffect(() => {
    if (!editingGroup || !editForm.date) return;
    let active = true;
    fetch(`/api/bookings?date=${editForm.date}&t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (active) setEditDateBookings(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [editingGroup, editForm.date]);

  const refreshAllViews = async () => {
    await Promise.all([
      fetchScheduleData(gridDate),
      fetchListData(filterDate, filterStatus),
    ]);
  };

  // --- Display Helpers ---
  const displayGridDateThai = useMemo(() => {
    if (!gridDate) return '';
    const dateObj = new Date(`${gridDate}T00:00:00`);
    const buddhistYear = dateObj.getFullYear() + 543;
    return `${format(dateObj, 'EEEEที่ dd MMMM', { locale: th })} ${buddhistYear}`;
  }, [gridDate]);

  const displayedGridCourts = useMemo(() => {
    return gridFilterCourtId === 'all'
      ? courts
      : courts.filter((c) => c.id === parseInt(gridFilterCourtId));
  }, [courts, gridFilterCourtId]);

  const defaultSelectedTotal = useMemo(() => {
    return selectedSlots.reduce((sum, slot) => {
      const court = courts.find((c) => c.id === slot.courtId);
      return sum + (court ? court.price : 0);
    }, 0);
  }, [selectedSlots, courts]);

  const shiftGridDate = (days: number) => {
    const d = addDays(new Date(`${gridDate}T00:00:00`), days);
    setGridDate(format(d, 'yyyy-MM-dd'));
  };

  // --- Schedule Grid Map O(1) ---
  const slotBookingMap = useMemo(() => {
    const map = new Map<string, Booking>();
    scheduleBookings.forEach((b) => {
      const s = (b.status || '').toUpperCase();
      if (s === 'REJECTED' || s === 'CANCELLED') return;
      const courtId = b.court?.id ?? b.courtId;
      if (!courtId) return;
      const cleanTime = normalizeSlotTime(b.startTime);
      const startHour = parseInt(cleanTime.split(':')[0]);
      map.set(`${courtId}_${cleanTime}`, b);
      if (!Number.isNaN(startHour)) {
        map.set(`${courtId}_h_${startHour}`, b);
      }
    });
    return map;
  }, [scheduleBookings]);

  const getSlotBooking = (courtId: number, slotTime: string): Booking | undefined => {
    const startHour = parseInt(slotTime.split(':')[0]);
    return slotBookingMap.get(`${courtId}_${slotTime}`) || slotBookingMap.get(`${courtId}_h_${startHour}`);
  };

  // --- Schedule Interactions ---
  const handleGridSlotClick = (courtId: number, timeIndex: number, existingBooking?: Booking) => {
    if (existingBooking) {
      // Find slots from the same booking batch (within 30s window) so separate bills on the same day aren't merged
      const targetBucket = Math.floor(new Date(existingBooking.createdAt).getTime() / 30000);
      const sameGroupBookings = scheduleBookings.filter((b) => {
        const bCourtId = b.court?.id ?? b.courtId;
        const targetCourtId = existingBooking.court?.id ?? existingBooking.courtId;
        const bBucket = Math.floor(new Date(b.createdAt).getTime() / 30000);
        return (
          b.customerName === existingBooking.customerName &&
          b.phoneNumber === existingBooking.phoneNumber &&
          bCourtId === targetCourtId &&
          b.status.toUpperCase() === existingBooking.status.toUpperCase() &&
          bBucket === targetBucket
        );
      });

      const group: GroupedBooking = {
        ...existingBooking,
        ids: sameGroupBookings.map((b) => b.id),
        totalPrice: sameGroupBookings.reduce((sum, b) => sum + b.price, 0),
        timeSlots: sameGroupBookings.map((b) => b.startTime),
      };
      openEditModal(group);
      return;
    }

    const exists = selectedSlots.some((s) => s.courtId === courtId && s.timeIndex === timeIndex);
    if (exists) {
      setSelectedSlots((prev) => prev.filter((s) => !(s.courtId === courtId && s.timeIndex === timeIndex)));
    } else {
      setSelectedSlots((prev) => [...prev, { courtId, timeIndex }]);
    }
  };

  const openCreateBookingModal = () => {
    setCreateForm({
      customerName: '',
      phoneNumber: '',
      status: 'PAY_AT_COURT',
      customPrice: String(defaultSelectedTotal),
      notifyLine: true,
    });
    setShowCreateModal(true);
  };

  const handleAdminCreateBooking = async () => {
    if (!createForm.customerName.trim()) {
      alert('กรุณากรอกชื่อลูกค้า');
      return;
    }
    if (selectedSlots.length === 0) {
      alert('กรุณาเลือกช่วงเวลาอย่างน้อย 1 ช่อง');
      return;
    }

    const parsedTotal = createForm.customPrice.trim() === ''
      ? defaultSelectedTotal
      : Number(createForm.customPrice);

    if (Number.isNaN(parsedTotal) || parsedTotal < 0) {
      alert('กรุณาระบุราคารวมเป็นตัวเลขที่ถูกต้อง');
      return;
    }

    setIsCreating(true);
    try {
      const sortedSlots = [...selectedSlots].sort((a, b) => {
        if (a.courtId !== b.courtId) return a.courtId - b.courtId;
        return a.timeIndex - b.timeIndex;
      });

      // Use court prices if total matches default; otherwise distribute customTotal cleanly
      const useDefaultPricing = parsedTotal === defaultSelectedTotal;
      const baseUnit = Math.floor(parsedTotal / sortedSlots.length);
      const remainder = parsedTotal - baseUnit * sortedSlots.length;

      const slotsPayload = sortedSlots.map((slot, idx) => {
        const court = courts.find((c) => c.id === slot.courtId);
        const price = useDefaultPricing
          ? (court ? court.price : 0)
          : baseUnit + (idx === 0 ? remainder : 0);

        return {
          courtId: slot.courtId,
          startTime: timeSlots[slot.timeIndex],
          price,
          status: createForm.status,
        };
      });

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: createForm.customerName.trim(),
          phoneNumber: createForm.phoneNumber.trim() || '-',
          date: gridDate,
          status: createForm.status,
          notify: createForm.notifyLine,
          slots: slotsPayload,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || 'เกิดข้อผิดพลาดในการบันทึกการจอง');
        await fetchScheduleData(gridDate);
        return;
      }

      alert(
        createForm.status === 'PAY_AT_COURT'
          ? 'จองล็อกคอร์ท (รอชำระหน้าสนาม) เรียบร้อยแล้ว'
          : 'บันทึกการจองและอนุมัติเรียบร้อยแล้ว'
      );
      setShowCreateModal(false);
      setSelectedSlots([]);
      await refreshAllViews();
    } catch (error) {
      console.error(error);
      alert('เชื่อมต่อ Server ไม่ได้');
    } finally {
      setIsCreating(false);
    }
  };

  // --- List & Edit Functions ---
  const handleDeleteGroup = async (ids: string[]) => {
    if (!confirm(`คุณต้องการลบ ${ids.length} รายการนี้ถาวรหรือไม่?`)) return;
    try {
      const res = await fetch('/api/bookings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });

      if (res.ok) {
        setBookings((prev) => prev.filter((b) => !ids.includes(b.id)));
        alert('ลบรายการเรียบร้อย');
        setEditingGroup(null);
        await refreshAllViews();
      } else {
        alert('เกิดข้อผิดพลาดในการลบรายการ');
      }
    } catch (error) {
      console.error(error);
      alert('เชื่อมต่อ Server ไม่ได้');
    }
  };

  const handleDeleteAll = async () => {
    if (!confirm('คำเตือน: คุณต้องการลบ "ประวัติการจองทั้งหมด" ใช่หรือไม่?')) return;
    if (!confirm('ข้อมูลจะหายไปถาวรและกู้คืนไม่ได้ ยืนยันที่จะลบหรือไม่?')) return;
    try {
      const res = await fetch('/api/bookings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'ALL' }),
      });
      if (res.ok) {
        alert('ล้างข้อมูลทั้งหมดเรียบร้อย');
        await refreshAllViews();
      }
    } catch (error) {
      console.error(error);
    }
  };

  const openEditModal = (group: GroupedBooking) => {
    setEditingGroup(group);
    const timesArray = Array.from(new Set(group.timeSlots.map(normalizeSlotTime))).sort();

    setEditForm({
      customerName: group.customerName,
      phoneNumber: group.phoneNumber,
      date: group.date.slice(0, 10),
      courtId: group.court.id,
      status: group.status.toUpperCase(),
      selectedTimes: timesArray,
      customPrice: String(group.totalPrice),
      priceEdited: false
    });
  };

  const isSlotOccupied = (slot: string) => {
    if (!editingGroup) return false;
    const pool = editDateBookings.length > 0 ? editDateBookings : bookings;
    return pool.some((b) =>
      b.date.slice(0, 10) === editForm.date &&
      (b.court?.id ?? b.courtId) === editForm.courtId &&
      normalizeSlotTime(b.startTime) === slot &&
      !['REJECTED', 'CANCELLED'].includes((b.status || '').toUpperCase()) &&
      !editingGroup.ids.includes(b.id)
    );
  };

  const toggleEditTimeSlot = (slot: string) => {
    setEditForm((prev) => {
      const exists = prev.selectedTimes.includes(slot);
      const nextTimes = exists
        ? prev.selectedTimes.filter((t) => t !== slot)
        : [...prev.selectedTimes, slot].sort();
      const selectedCourt = courts.find((c) => c.id === prev.courtId);
      const nextDefaultPrice = (selectedCourt?.price || 0) * nextTimes.length;
      return {
        ...prev,
        selectedTimes: nextTimes,
        customPrice: prev.priceEdited ? prev.customPrice : String(nextDefaultPrice),
      };
    });
  };

  const handleSaveEdit = async (overrideStatus?: string) => {
    if (!editingGroup) return;
    if (!editForm.customerName.trim()) return alert('กรุณาระบุชื่อลูกค้า');
    if (editForm.selectedTimes.length === 0) return alert('กรุณาเลือกเวลาอย่างน้อย 1 ช่อง หรือกดลบทั้งกลุ่ม');

    const parsedTotal = editForm.customPrice.trim() === ''
      ? editingGroup.totalPrice
      : Number(editForm.customPrice);

    if (Number.isNaN(parsedTotal) || parsedTotal < 0) {
      return alert('กรุณาระบุราคารวมเป็นตัวเลขที่ถูกต้อง');
    }

    const targetStatus = overrideStatus || editForm.status;
    const confirmMsg = overrideStatus === 'APPROVED'
      ? 'ยืนยันรับชำระเงินและอนุมัติรายการนี้?'
      : `ยืนยันการแก้ไขข้อมูล?\n(จำนวนชั่วโมง: ${editForm.selectedTimes.length} ชม. | ราคารวม: ${parsedTotal.toLocaleString()} บาท)`;
    if (!confirm(confirmMsg)) return;

    setIsSavingEdit(true);
    try {
      const originalIds = editingGroup.ids;
      const newTimes = editForm.selectedTimes;
      const cleanName = editForm.customerName.trim();
      const cleanPhone = editForm.phoneNumber.trim() || '-';

      const preserveExistingPrices =
        parsedTotal === editingGroup.totalPrice &&
        newTimes.length === originalIds.length &&
        editForm.courtId === editingGroup.court.id;

      const baseUnit = Math.floor(parsedTotal / newTimes.length);
      const remainder = parsedTotal - baseUnit * newTimes.length;

      const promises: Promise<Response>[] = [];

      const commonCount = Math.min(originalIds.length, newTimes.length);
      for (let i = 0; i < commonCount; i++) {
        const slotPrice = baseUnit + (i === 0 ? remainder : 0);
        const payload: Record<string, unknown> = {
          id: originalIds[i],
          customerName: cleanName,
          phoneNumber: cleanPhone,
          date: editForm.date,
          startTime: newTimes[i],
          courtId: editForm.courtId,
          status: targetStatus,
        };
        if (!preserveExistingPrices) {
          payload.price = slotPrice;
        }
        promises.push(
          fetch('/api/bookings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          })
        );
      }

      if (newTimes.length > originalIds.length) {
        for (let i = commonCount; i < newTimes.length; i++) {
          const slotPrice = baseUnit + (i === 0 ? remainder : 0);
          promises.push(
            fetch('/api/bookings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                customerName: cleanName,
                phoneNumber: cleanPhone,
                date: editForm.date,
                startTime: newTimes[i],
                courtId: editForm.courtId,
                price: slotPrice,
                notify: false,
                status: targetStatus,
                slipUrl: editingGroup.slipUrl
              })
            })
          );
        }
      }

      if (originalIds.length > newTimes.length) {
        for (let i = commonCount; i < originalIds.length; i++) {
          promises.push(
            fetch('/api/bookings', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: originalIds[i] })
            })
          );
        }
      }

      const responses = await Promise.all(promises);
      const failedRes = responses.find((r) => !r.ok);
      if (failedRes) {
        const errData = await failedRes.json().catch(() => ({}));
        alert(errData.error || 'เกิดข้อผิดพลาดในการบันทึกบางรายการ');
        await refreshAllViews();
        return;
      }

      alert('บันทึกข้อมูลเรียบร้อย');
      setEditingGroup(null);
      await refreshAllViews();
    } catch (error) {
      console.error(error);
      alert('เกิดข้อผิดพลาด');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Helper: Status Badge
  const getStatusBadge = (status: string) => {
    const s = status.toUpperCase();
    switch (s) {
      case 'PAY_AT_COURT':
        return <span className="bg-purple-100 text-purple-700 border border-purple-200 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">ล็อกคอร์ท (จ่ายหน้าสนาม)</span>;
      case 'PAID_VERIFY':
        return <span className="bg-yellow-100 text-yellow-700 border border-yellow-200 px-3 py-1 rounded-full text-xs font-bold animate-pulse whitespace-nowrap">⏳ รอตรวจสอบ</span>;
      case 'PENDING':
        return <span className="bg-red-100 text-red-600 border border-red-200 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">รอชำระเงิน</span>;
      case 'APPROVED':
        return <span className="bg-green-100 text-green-700 border border-green-200 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">✅ อนุมัติ</span>;
      case 'REJECTED':
        return <span className="bg-slate-100 text-red-600 border border-red-200 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">❌ ปฏิเสธ</span>;
      default:
        return <span className="bg-slate-100 text-slate-500 border border-slate-200 px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap">{statusLabels[s] || status}</span>;
    }
  };

  // Logic Grouping for History List
  const groupedBookings = useMemo(() => {
    const filtered = bookings.filter((b) => {
      const matchesStatus = filterStatus === 'all' || b.status.toUpperCase() === filterStatus.toUpperCase();
      let matchesDate = true;
      if (filterDate) {
        matchesDate = format(new Date(b.date), 'yyyy-MM-dd') === filterDate;
      }
      const matchesSearch = !searchTerm.trim() ||
        b.phoneNumber.includes(searchTerm.trim()) ||
        b.customerName.toLowerCase().includes(searchTerm.trim().toLowerCase());
      return matchesStatus && matchesDate && matchesSearch;
    });

    const dateGroups: { [key: string]: Booking[] } = {};
    filtered.forEach((booking) => {
      const dateKey = format(new Date(booking.date), 'yyyy-MM-dd');
      if (!dateGroups[dateKey]) dateGroups[dateKey] = [];
      dateGroups[dateKey].push(booking);
    });

    return Object.keys(dateGroups)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())
      .map((dateKey) => {
        const rawBookings = dateGroups[dateKey];
        const subGroups: { [key: string]: GroupedBooking } = {};

        rawBookings.forEach((b) => {
          const timeBucket = Math.floor(new Date(b.createdAt).getTime() / 30000);
          const groupKey = `${b.customerName}-${b.phoneNumber}-${b.court.id}-${b.status}-${timeBucket}`;
          if (!subGroups[groupKey]) {
            subGroups[groupKey] = {
              ...b,
              ids: [b.id],
              totalPrice: b.price,
              timeSlots: [b.startTime]
            };
          } else {
            subGroups[groupKey].ids.push(b.id);
            subGroups[groupKey].totalPrice += b.price;
            subGroups[groupKey].timeSlots.push(b.startTime);
            if (b.slipUrl && !subGroups[groupKey].slipUrl) subGroups[groupKey].slipUrl = b.slipUrl;
          }
        });

        return {
          date: dateKey,
          items: Object.values(subGroups).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        };
      });
  }, [bookings, filterStatus, filterDate, searchTerm]);

  const todayStr = getLocalTodayStr();
  const currentHour = new Date().getHours();

  return (
    <div className="space-y-6 animate-fade-in relative p-4 md:p-6 bg-slate-50 min-h-screen pb-28">

      {/* Top View Switcher Tabs */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-2 flex flex-col sm:flex-row gap-2">
        <button
          onClick={() => setActiveTab('schedule')}
          className={`flex-1 py-3 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'schedule'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          ตารางจองสนาม (รับจอง / ล็อกคอร์ทให้ลูกค้า)
        </button>
        <button
          onClick={() => setActiveTab('list')}
          className={`flex-1 py-3 px-4 rounded-xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer ${
            activeTab === 'list'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          รายการประวัติการจองทั้งหมด
        </button>
      </div>

      {/* Image Modal */}
      {previewImage && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4 cursor-pointer" onClick={() => setPreviewImage(null)}>
          <img src={previewImage} alt="Slip Full" className="max-h-screen object-contain" />
        </div>
      )}

      {/* Create Booking Modal (Admin จองให้ลูกค้า) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 p-6 max-h-[92vh] overflow-y-auto animate-scale-in">
            <div className="flex justify-between items-center mb-5 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-xl font-extrabold text-slate-800">จองสนามให้ลูกค้า (แอดมิน)</h3>
                <p className="text-xs text-slate-500 mt-0.5">สำหรับลูกค้าโทรจองหรือ Walk-in หน้าเคาน์เตอร์</p>
              </div>
              <button
                onClick={() => setShowCreateModal(false)}
                className="bg-slate-100 hover:bg-slate-200 p-2 rounded-full text-slate-500 hover:text-red-500 transition cursor-pointer"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            {/* Selected Summary */}
            <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 mb-5">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-slate-500">วันที่เล่น</span>
                <span className="text-sm font-extrabold text-slate-800">{displayGridDateThai}</span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {[...selectedSlots]
                  .sort((a, b) => (a.courtId !== b.courtId ? a.courtId - b.courtId : a.timeIndex - b.timeIndex))
                  .map((slot, idx) => {
                    const c = courts.find((court) => court.id === slot.courtId);
                    return (
                      <div key={idx} className="flex justify-between items-center text-xs bg-white px-3 py-2 rounded-lg border border-blue-100">
                        <span className="font-bold text-slate-700">
                          {c?.name.replace('COURT', 'สนาม')} ({timeSlots[slot.timeIndex]} น.)
                        </span>
                        <span className="font-bold text-blue-600">{c?.price.toLocaleString()} บาท</span>
                      </div>
                    );
                  })}
              </div>
              <div className="border-t border-blue-200 mt-3 pt-2.5 flex justify-between items-center">
                <span className="text-xs font-bold text-blue-800">ราคาตามอัตราสนาม ({selectedSlots.length} ชม.)</span>
                <span className="text-lg font-extrabold text-blue-600">{defaultSelectedTotal.toLocaleString()} บาท</span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">
                  ชื่อลูกค้า <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={createForm.customerName}
                  onChange={(e) => setCreateForm({ ...createForm, customerName: e.target.value })}
                  disabled={isCreating}
                  placeholder="เช่น คุณสมชาย (โทรจอง) หรือ ชื่อเล่นลูกค้า"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-800 font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">
                  เบอร์โทรศัพท์ <span className="text-xs font-normal text-slate-400">(ไม่บังคับ — เว้นว่างได้)</span>
                </label>
                <input
                  type="tel"
                  value={createForm.phoneNumber}
                  onChange={(e) => setCreateForm({ ...createForm, phoneNumber: e.target.value })}
                  disabled={isCreating}
                  placeholder="0xx-xxx-xxxx หรือเว้นว่างไว้ถ้าไม่มี"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-800 font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Booking Status Type */}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">รูปแบบการยืนยัน</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, status: 'PAY_AT_COURT' })}
                    className={`p-3 rounded-xl border-2 text-left transition cursor-pointer ${
                      createForm.status === 'PAY_AT_COURT'
                        ? 'border-purple-600 bg-purple-50 text-purple-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-extrabold text-sm">จองล็อกคอร์ท</div>
                    <div className="text-[11px] opacity-80 mt-0.5">รอจ่ายหน้าสนาม (ไม่โดนลบอัตโนมัติ)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, status: 'APPROVED' })}
                    className={`p-3 rounded-xl border-2 text-left transition cursor-pointer ${
                      createForm.status === 'APPROVED'
                        ? 'border-green-600 bg-green-50 text-green-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <div className="font-extrabold text-sm">อนุมัติทันที</div>
                    <div className="text-[11px] opacity-80 mt-0.5">จ่ายแล้ว (เงินสด/โอน) ลงบัญชีรายได้</div>
                  </button>
                </div>
              </div>

              {/* Editable Price */}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">
                  ราคารวมสุทธิ (บาท) <span className="text-xs font-normal text-slate-400">(แก้ไขได้กรณีลดราคา/เหมา)</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={createForm.customPrice}
                  onChange={(e) => setCreateForm({ ...createForm, customPrice: e.target.value })}
                  disabled={isCreating}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-800 font-bold focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>

              {/* LINE Notify Toggle */}
              <label className="flex items-center gap-2.5 text-sm text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createForm.notifyLine}
                  onChange={(e) => setCreateForm({ ...createForm, notifyLine: e.target.checked })}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
                <span className="font-medium">ส่งแจ้งเตือนรายการนี้เข้า LINE แอดมิน</span>
              </label>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isCreating}
                  className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleAdminCreateBooking}
                  disabled={isCreating}
                  className={`flex-[2] py-3 rounded-xl font-bold text-white shadow-lg transition cursor-pointer ${
                    isCreating
                      ? 'bg-slate-400 cursor-not-allowed'
                      : createForm.status === 'PAY_AT_COURT'
                        ? 'bg-purple-600 hover:bg-purple-700'
                        : 'bg-green-600 hover:bg-green-700'
                  }`}
                >
                  {isCreating
                    ? 'กำลังบันทึก...'
                    : createForm.status === 'PAY_AT_COURT'
                      ? 'ยืนยันจองล็อกคอร์ท'
                      : 'ยืนยันและอนุมัติทันที'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal (จัดการกลุ่ม) */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl p-6 animate-scale-in max-h-[95vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b pb-2">
              <h3 className="text-xl font-bold text-slate-800">จัดการการจอง ({editingGroup.ids.length} รายการ)</h3>
              <button onClick={() => setEditingGroup(null)} className="text-slate-400 hover:text-red-500 text-2xl cursor-pointer">×</button>
            </div>

            <div className="space-y-4">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex justify-between items-center gap-3">
                <div className="flex-1 space-y-2">
                  <div>
                    <label className="text-xs font-bold text-slate-500 uppercase block mb-0.5">ชื่อลูกค้า</label>
                    <input
                      type="text"
                      value={editForm.customerName}
                      onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm font-bold text-slate-800 bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 uppercase block mb-0.5">เบอร์โทร</label>
                    <input
                      type="text"
                      value={editForm.phoneNumber}
                      onChange={(e) => setEditForm({ ...editForm, phoneNumber: e.target.value })}
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 bg-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <label className="text-xs font-bold text-slate-500 uppercase block mb-1">ราคารวม (บาท)</label>
                  <input
                    type="number"
                    min={0}
                    value={editForm.customPrice}
                    onChange={(e) => setEditForm({ ...editForm, customPrice: e.target.value, priceEdited: true })}
                    className="w-28 text-right border border-slate-300 rounded-lg px-2.5 py-1.5 text-lg font-extrabold text-blue-600 bg-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {editingGroup.slipUrl && (
                <div className="text-center bg-slate-50 p-2 rounded-lg border border-dashed border-slate-300">
                  <label className="text-xs font-bold text-slate-500 mb-2 block">หลักฐานการโอน</label>
                  <img
                    src={editingGroup.slipUrl}
                    alt="Slip"
                    className="h-32 mx-auto rounded-lg border cursor-pointer hover:opacity-80 transition"
                    onClick={() => setPreviewImage(editingGroup.slipUrl!)}
                  />
                  <p className="text-[10px] text-slate-400 mt-1">(คลิกเพื่อขยาย)</p>
                </div>
              )}

              {/* Quick Pay & Approve Action for PAY_AT_COURT or PAID_VERIFY */}
              {(editForm.status === 'PAY_AT_COURT' || editForm.status === 'PAID_VERIFY') && (
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => handleSaveEdit('APPROVED')}
                  className="w-full py-2.5 px-4 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-sm shadow-sm transition cursor-pointer"
                >
                  {editForm.status === 'PAY_AT_COURT'
                    ? 'ลูกค้าจ่ายเงินหน้าสนามแล้ว -> กดเพื่ออนุมัติทันที'
                    : 'ตรวจสอบแล้ว -> อนุมัติรายการนี้ทันที'}
                </button>
              )}

              <div>
                <label className="text-sm font-bold text-slate-700 mb-1 block">เปลี่ยนสถานะ</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="w-full border-2 rounded-lg p-2 font-bold bg-white text-slate-700 focus:border-blue-500 focus:outline-none"
                >
                  <option value="PAY_AT_COURT">ล็อกคอร์ท (รอจ่ายหน้าสนาม)</option>
                  <option value="PENDING">รอชำระเงิน</option>
                  <option value="PAID_VERIFY">รอตรวจสอบสลิป</option>
                  <option value="APPROVED">อนุมัติ (เรียบร้อย)</option>
                  <option value="REJECTED">ปฏิเสธ</option>
                  <option value="CANCELLED">ยกเลิก</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-bold text-slate-500 mb-1 block">วันที่</label>
                  <input
                    type="date"
                    value={editForm.date}
                    onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                    className="w-full border border-slate-300 rounded-lg p-2 text-slate-700"
                  />
                </div>
                <div>
                  <label className="text-sm font-bold text-slate-500 mb-1 block">สนาม</label>
                  <select
                    value={editForm.courtId}
                    onChange={(e) => {
                      const nextCourtId = parseInt(e.target.value);
                      const nextCourt = courts.find((c) => c.id === nextCourtId);
                      setEditForm((prev) => ({
                        ...prev,
                        courtId: nextCourtId,
                        customPrice: prev.priceEdited
                          ? prev.customPrice
                          : String((nextCourt?.price || 0) * prev.selectedTimes.length),
                      }));
                    }}
                    className="w-full border border-slate-300 rounded-lg p-2 text-slate-700"
                  >
                    {courts.map((c) => (
                      <option key={c.id} value={c.id}>{c.name.replace('COURT', 'สนาม')}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* ตารางเลือกเวลาแบบแก้ไขได้ */}
              <div>
                <label className="text-sm font-bold text-slate-500 mb-2 block flex justify-between">
                  <span>เวลาที่จอง (แก้ไขได้)</span>
                  <span className="text-xs font-normal text-slate-400">สีแดง = ไม่ว่าง</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {timeSlots.map((slot) => {
                    const occupied = isSlotOccupied(slot);
                    const selected = editForm.selectedTimes.includes(slot);

                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={occupied}
                        onClick={() => toggleEditTimeSlot(slot)}
                        className={`
                          text-xs py-2 px-1 rounded-lg border font-bold transition-all cursor-pointer
                          ${occupied
                            ? 'bg-red-50 text-red-300 border-red-100 cursor-not-allowed'
                            : selected
                              ? 'bg-blue-600 text-white border-blue-600 shadow-md transform scale-105'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:bg-blue-50'
                          }
                        `}
                      >
                        {slot} {occupied && '(ไม่ว่าง)'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex gap-3 mt-8 pt-4 border-t">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => handleDeleteGroup(editingGroup.ids)}
                className="py-3 px-4 rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                ลบทั้งกลุ่ม
              </button>
              <div className="flex-1"></div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingGroup(null)}
                className="py-3 px-6 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => handleSaveEdit()}
                className="py-3 px-6 rounded-xl bg-blue-600 text-white font-bold shadow-lg hover:bg-blue-700 cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'กำลังบันทึก...' : 'บันทึก'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 1: SCHEDULE GRID (ตารางจองสนามสำหรับแอดมิน) ==================== */}
      {activeTab === 'schedule' && (
        <div className="space-y-6">
          {/* Controls Header */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold text-slate-800">ตารางจองสนาม (รับจอง / ล็อกคอร์ทให้ลูกค้า)</h2>
                <p className="text-xs text-slate-500 mt-1">
                  คลิกช่องสีเขียวเพื่อจองให้ลูกค้า หรือคลิกช่องที่มีคนจองแล้วเพื่อดูข้อมูล / รับเงิน / แก้ไข / ยกเลิก
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => shiftGridDate(-1)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  &lt; วันก่อนหน้า
                </button>
                <input
                  type="date"
                  value={gridDate}
                  onChange={(e) => e.target.value && setGridDate(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-700 focus:border-blue-500 focus:outline-none cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setGridDate(getLocalTodayStr())}
                  className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition cursor-pointer"
                >
                  วันนี้
                </button>
                <button
                  type="button"
                  onClick={() => shiftGridDate(1)}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  วันถัดไป &gt;
                </button>

                <select
                  value={gridFilterCourtId}
                  onChange={(e) => setGridFilterCourtId(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold text-slate-700 focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">แสดงทุกคอร์ท</option>
                  {courts.map((c) => (
                    <option key={c.id} value={c.id}>{c.name.replace('COURT', 'สนาม')}</option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => fetchScheduleData(gridDate)}
                  className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-bold transition cursor-pointer"
                >
                  รีเฟรช
                </button>
              </div>
            </div>

            {/* Date Title + Legend */}
            <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col items-center gap-3">
              <div className="text-2xl font-extrabold text-slate-800">{displayGridDateThai}</div>
              <div className="flex flex-wrap justify-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-emerald-300 rounded border border-emerald-400"></div>
                  <span className="text-slate-700">ว่าง (คลิกเพื่อจอง)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-amber-300 rounded ring-2 ring-blue-600"></div>
                  <span className="text-slate-700">ที่เลือกไว้</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-purple-600 rounded"></div>
                  <span className="text-slate-700">ล็อกคอร์ท (รอจ่ายหน้าสนาม)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-slate-800 rounded"></div>
                  <span className="text-slate-700">อนุมัติแล้ว</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-yellow-400 rounded"></div>
                  <span className="text-slate-700">รอตรวจสลิป</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="w-4 h-4 bg-red-500 rounded"></div>
                  <span className="text-slate-700">รอโอน (ลูกค้า)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Schedule Grid */}
          <div className="overflow-x-auto pb-4">
            {scheduleLoading ? (
              <div className="min-w-[1000px] grid grid-cols-6 gap-4">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm animate-pulse p-3 space-y-2">
                    <div className="h-6 bg-slate-200 rounded w-2/3"></div>
                    <div className="h-4 bg-slate-100 rounded w-1/2"></div>
                    {[...Array(14)].map((_, j) => (
                      <div key={j} className="h-11 bg-slate-100 rounded"></div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div className={`min-w-[1000px] grid gap-4 ${displayedGridCourts.length === 1 ? 'grid-cols-1 max-w-md mx-auto' : 'grid-cols-6'}`}>
                {displayedGridCourts.map((court) => {
                  const isClosedMaintenance = court.closures?.some((closure) => {
                    const start = closure.startDate.slice(0, 10);
                    const end = closure.endDate.slice(0, 10);
                    return gridDate >= start && gridDate <= end;
                  });

                  return (
                    <div key={court.id} className={`bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm relative ${isClosedMaintenance ? 'opacity-65' : ''}`}>
                      {isClosedMaintenance && (
                        <div className="absolute inset-0 z-20 bg-slate-100/85 flex flex-col items-center justify-center text-slate-600 pointer-events-none">
                          <span className="font-extrabold text-base">ปิดปรับปรุง</span>
                          <span className="text-xs mt-1">งดรับจองวันนี้</span>
                        </div>
                      )}

                      <div className="bg-white p-3.5 border-b border-slate-200">
                        <span className="font-extrabold text-slate-800 text-base block">{court.name.replace('COURT', 'สนาม')}</span>
                        <span className="text-[11px] text-slate-500 font-bold block mt-0.5">{court.type}</span>
                        <span className="text-[11px] text-blue-600 font-extrabold">฿{court.price}/ชม.</span>
                      </div>

                      <div className="divide-y divide-slate-100 bg-slate-50">
                        {timeSlots.map((slot, index) => {
                          const existing = getSlotBooking(court.id, slot);
                          const isSelected = selectedSlots.some((s) => s.courtId === court.id && s.timeIndex === index);
                          const slotStartHour = parseInt(slot.split(':')[0]);
                          const isPassedToday = gridDate === todayStr && slotStartHour <= currentHour;

                          let cellClass = isPassedToday
                            ? 'bg-emerald-100/70 hover:bg-emerald-200 text-slate-700'
                            : 'bg-emerald-300 hover:bg-emerald-400 text-slate-800';
                          let badgeText = isPassedToday ? 'ว่าง (รอบปัจจุบัน/ผ่าน)' : 'ว่าง';

                          if (existing) {
                            const st = existing.status.toUpperCase();
                            if (st === 'PAY_AT_COURT') {
                              cellClass = 'bg-purple-600 hover:bg-purple-700 text-white';
                              badgeText = 'ล็อกคอร์ท';
                            } else if (st === 'PAID_VERIFY') {
                              cellClass = 'bg-yellow-400 hover:bg-yellow-500 text-slate-900';
                              badgeText = 'รอตรวจ';
                            } else if (st === 'PENDING') {
                              cellClass = 'bg-red-500 hover:bg-red-600 text-white';
                              badgeText = 'รอโอน';
                            } else {
                              cellClass = 'bg-slate-800 hover:bg-slate-900 text-white';
                              badgeText = 'อนุมัติ';
                            }
                          } else if (isSelected) {
                            cellClass = 'bg-amber-300 ring-2 ring-inset ring-blue-600 text-slate-900 z-10';
                          }

                          return (
                            <button
                              key={slot}
                              type="button"
                              disabled={isClosedMaintenance}
                              onClick={() => !isClosedMaintenance && handleGridSlotClick(court.id, index, existing)}
                              title={
                                existing
                                  ? `${existing.customerName} (${existing.phoneNumber}) - คลิกเพื่อจัดการ`
                                  : `คลิกเพื่อเลือกจอง ${court.name.replace('COURT', 'สนาม')} เวลา ${slot}`
                              }
                              className={`w-full p-2.5 h-14 flex items-center justify-between text-xs font-bold transition-all duration-150 cursor-pointer text-left ${cellClass}`}
                            >
                              <span className="shrink-0">{slot}</span>

                              {existing ? (
                                <div className="flex flex-col items-end min-w-0 ml-1.5">
                                  <span className="text-[11px] font-extrabold truncate max-w-[85px]">
                                    {existing.customerName}
                                  </span>
                                  <span className="text-[9px] opacity-85 leading-none mt-0.5">
                                    {badgeText}
                                  </span>
                                </div>
                              ) : isSelected ? (
                                <span className="text-blue-700 font-extrabold text-sm">เลือกแล้ว</span>
                              ) : (
                                <span className="text-[10px] opacity-75 truncate ml-1">{isPassedToday ? 'รอบผ่าน/ปัจจุบัน' : 'ว่าง'}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sticky Bottom Selection Bar */}
          {selectedSlots.length > 0 && !showCreateModal && (
            <div className="fixed bottom-0 left-0 md:left-64 right-0 bg-white border-t border-slate-200 shadow-[0_-6px_25px_rgba(0,0,0,0.12)] p-4 z-40">
              <div className="max-w-4xl mx-auto flex flex-col sm:flex-row justify-between items-center gap-3">
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-xs text-slate-500 font-bold block">ช่องที่เลือกสำหรับจองให้ลูกค้า</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-extrabold text-blue-600">{selectedSlots.length}</span>
                      <span className="text-sm text-slate-600 font-bold">ชั่วโมง</span>
                      <span className="text-lg font-extrabold text-slate-800 ml-2">{defaultSelectedTotal.toLocaleString()} บาท</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setSelectedSlots([])}
                    className="px-4 py-3 rounded-xl border border-slate-200 text-slate-600 font-bold text-sm hover:bg-slate-50 cursor-pointer"
                  >
                    ล้างที่เลือก
                  </button>
                  <button
                    type="button"
                    onClick={openCreateBookingModal}
                    className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 text-white px-7 py-3 rounded-xl font-bold text-sm shadow-lg shadow-blue-200 active:scale-95 transition cursor-pointer"
                  >
                    กรอกชื่อลูกค้า / ยืนยันจอง
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: LIST VIEW (รายการประวัติการจอง) ==================== */}
      {activeTab === 'list' && (
        <div className="space-y-6">
          {/* Filter Bar & Table */}
          <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6 flex flex-col xl:flex-row justify-between items-center gap-4">
            <div className="flex flex-col sm:flex-row items-center gap-3 w-full xl:w-auto">
              <h2 className="text-xl font-extrabold text-slate-800 whitespace-nowrap">ประวัติการจอง</h2>
              <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-lg border border-slate-200">
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => {
                    const newDate = e.target.value;
                    setFilterDate(newDate);
                    fetchListData(newDate, filterStatus);
                  }}
                  className="bg-transparent text-sm font-bold text-slate-600 focus:outline-none cursor-pointer"
                />
                {filterDate && (
                  <button
                    onClick={() => {
                      setFilterDate('');
                      fetchListData('', filterStatus);
                    }}
                    className="text-xs text-red-500 font-bold px-2 hover:underline cursor-pointer"
                  >
                    ดูทั้งหมด
                  </button>
                )}
              </div>

              {/* ค้นหาเบอร์โทร / ชื่อลูกค้า */}
              <div className="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-slate-400"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input
                  type="text"
                  placeholder="ค้นหาเบอร์ / ชื่อ..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-transparent text-sm font-bold text-slate-700 focus:outline-none placeholder:text-slate-400 w-32 sm:w-40"
                />
                {searchTerm && (
                  <button onClick={() => setSearchTerm('')} className="text-xs text-slate-400 hover:text-red-500 font-bold cursor-pointer">×</button>
                )}
              </div>

              <button onClick={handleDeleteAll} className="text-xs bg-red-50 text-red-600 px-3 py-2 rounded-lg font-bold border border-red-100 hover:bg-red-100 flex items-center gap-1 cursor-pointer">
                ล้างทั้งหมด
              </button>
            </div>

            <div className="flex gap-2 flex-wrap justify-center overflow-x-auto pb-2 md:pb-0">
              {['all', 'PAY_AT_COURT', 'PAID_VERIFY', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].map((status) => (
                <button
                  key={status}
                  onClick={() => {
                    setFilterStatus(status);
                    fetchListData(filterDate, status);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    filterStatus === status ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {status === 'PAID_VERIFY'
                    ? 'รอตรวจสอบ'
                    : status === 'PAY_AT_COURT'
                      ? 'ล็อกคอร์ท (จ่ายหน้าสนาม)'
                      : statusLabels[status] || status}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6 animate-pulse space-y-4">
              <div className="h-6 w-48 bg-slate-200 rounded"></div>
              <div className="space-y-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded-xl"></div>
                ))}
              </div>
            </div>
          ) : groupedBookings.length > 0 ? (
            groupedBookings.map((group) => (
              <div key={group.date} className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="bg-slate-100/50 px-6 py-4 border-b border-slate-100 flex items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-700">{format(parseISO(group.date), 'eeeeที่ d MMMM yyyy', { locale: th })}</h3>
                  <span className="text-xs bg-white border border-slate-200 text-slate-500 px-2 py-1 rounded-full ml-auto md:ml-2">
                    {group.items.length} รายการ (กลุ่ม)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-slate-500 text-xs uppercase hidden md:table-header-group">
                      <tr>
                        <th className="p-4">เวลาจอง</th>
                        <th className="p-4">ลูกค้า</th>
                        <th className="p-4">สนาม</th>
                        <th className="p-4">เวลาเล่น</th>
                        <th className="p-4">ราคารวม</th>
                        <th className="p-4">สถานะ</th>
                        <th className="p-4 text-center">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {group.items.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50 transition-colors flex flex-col md:table-row p-4 md:p-0">
                          <td className="p-2 md:p-4 text-slate-500 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">เวลาทำรายการ:</span>
                            {format(new Date(b.createdAt), 'HH:mm', { locale: th })} น.
                          </td>
                          <td className="p-2 md:p-4 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">ลูกค้า:</span>
                            <div>
                              <div className="font-bold text-slate-800">{b.customerName}</div>
                              <div className="text-xs text-slate-400">{b.phoneNumber}</div>
                            </div>
                          </td>
                          <td className="p-2 md:p-4 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">สนาม:</span>
                            <span className="font-bold text-blue-600">{b.court.name.replace('COURT', 'สนาม')}</span>
                          </td>
                          <td className="p-2 md:p-4 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">เวลาเล่น:</span>
                            <div className="flex flex-wrap gap-1">
                              {b.timeSlots.sort().map((t, i) => (
                                <span key={i} className="bg-slate-100 px-2 py-1 rounded text-xs font-bold text-slate-600 whitespace-nowrap">
                                  {t} น.
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="p-2 md:p-4 font-bold text-slate-800 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">ราคารวม:</span>
                            {b.totalPrice.toLocaleString()}.-
                          </td>
                          <td className="p-2 md:p-4 md:table-cell flex justify-between">
                            <span className="md:hidden font-bold">สถานะ:</span>
                            {getStatusBadge(b.status)}
                          </td>
                          <td className="p-2 md:p-4 text-center md:table-cell flex justify-end">
                            <button onClick={() => openEditModal(b)} className="bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-600 px-3 py-1.5 rounded-lg transition font-bold cursor-pointer" title="จัดการกลุ่มนี้">
                              แก้ไข
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          ) : (
            <div className="bg-white rounded-3xl p-16 text-center border border-slate-200">
              <p className="text-slate-400 font-bold">ไม่พบประวัติการจอง</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
