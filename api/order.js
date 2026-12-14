// api/order.js
// Order Management Operations (Admin & Customer Order Details)

const { getOrdersCollection } = require("./_db");
const {
  setCors,
  parseBody,
  ok,
  badRequest,
  notFound,
  serverError,
  verifyAdminRequest,
  requireAdminAuth,
} = require("./_helpers");

function isOrderInsideDhaka(order) {
  const district = String(
    order?.customer?.district ||
    order?.customer?.jela ||
    ""
  ).trim().toLowerCase();

  if (district) {
    return district === "dhaka" || district.includes("dhaka") || district.includes("ঢাকা");
  }

  const addr = String(
    order?.customer?.full_address ||
    order?.customer?.address_detail ||
    ""
  ).trim().toLowerCase();

  if (addr) {
    return addr.includes("dhaka") || addr.includes("ঢাকা");
  }

  return false;
}

function computeOrderTotals(order) {
  if (!order) return { rawSubtotal: 0, netBase: 0, combinedTotal: 0 };

  let rawSubtotal = null;
  if (order.subtotal !== undefined && order.subtotal !== null && !isNaN(Number(order.subtotal))) {
    rawSubtotal = Number(order.subtotal);
  } else if (Array.isArray(order.items) && order.items.length > 0) {
    rawSubtotal = order.items.reduce((sum, item) => {
      const lineTotal = (item.subtotal !== undefined && !isNaN(Number(item.subtotal)))
        ? Number(item.subtotal)
        : (Number(item.price) || 0) * (Number(item.qty || item.quantity) || 1);
      return sum + lineTotal;
    }, 0);
  } else {
    rawSubtotal = Number(order.payment_amount) || 0;
  }

  rawSubtotal = Math.round(rawSubtotal * 100) / 100;
  const discount = Number(order.discount_amount) || 0;
  const netBase = Math.max(0, Math.round((rawSubtotal - discount) * 100) / 100);
  const deliveryCharge = isOrderInsideDhaka(order) ? 60 : 90;
  const expectedDeliveryInclusive = Math.round((netBase + deliveryCharge) * 100) / 100;

  const storedPaymentAmount = Number(order.payment_amount);
  const combinedTotal =
    !isNaN(storedPaymentAmount) && storedPaymentAmount > netBase
      ? Math.round(storedPaymentAmount * 100) / 100
      : expectedDeliveryInclusive;

  return { rawSubtotal, netBase, combinedTotal };
}

function normalizeOrderRecord(order, isAdmin = true) {
  if (!order) return null;
  const { rawSubtotal, combinedTotal } = computeOrderTotals(order);

  const normalized = {
    ...order,
    subtotal: rawSubtotal,
    payment_amount: combinedTotal,
  };

  delete normalized.delivery_charge;
  delete normalized.shipping_charge;
  delete normalized.pathao_delivery_fee;
  delete normalized.delivery_fee;
  if (normalized.courier && typeof normalized.courier === "object") {
    normalized.courier = { ...normalized.courier };
    delete normalized.courier.delivery_fee;
    if ((normalized.payment_method || "cod").toLowerCase() === "cod") {
      normalized.courier.amount_to_collect = Math.round(combinedTotal);
    }
  }

  if (!isAdmin) {
    return {
      invoice_number: normalized.invoice_number,
      subtotal: normalized.subtotal,
      discount_amount: normalized.discount_amount || 0,
      coupon_code: normalized.coupon_code || null,
      payment_amount: normalized.payment_amount,
      currency: normalized.currency || "BDT",
      payment_method: normalized.payment_method,
      status: normalized.status,
      courier_status: normalized.courier_status || null,
      customer: normalized.customer ? {
        name: normalized.customer.name,
        phone: normalized.customer.phone,
        email: normalized.customer.email,
        full_address: normalized.customer.full_address,
        ...(normalized.customer.district ? { district: normalized.customer.district, jela: normalized.customer.jela || normalized.customer.district } : {}),
        ...(normalized.customer.upazila ? { upazila: normalized.customer.upazila, upozela: normalized.customer.upozela || normalized.customer.upazila } : {}),
        ...(normalized.customer.address_detail ? { address_detail: normalized.customer.address_detail } : {}),
      } : {},
      items: normalized.items || [],
      created_at: normalized.created_at,
      updated_at: normalized.updated_at,
    };
  }

  return normalized;
}

function buildOrderQuery({ filter, search, status, payment_method, courier_status } = {}) {
  const conditions = [];

  if (filter && filter !== "all") {
    const f = String(filter).trim().toLowerCase();
    if (f === "ready") {
      conditions.push({
        courier_status: { $ne: "dispatched" },
        status: { $ne: "cancelled" },
      });
    } else if (f === "dispatched") {
      conditions.push({ courier_status: "dispatched" });
    } else if (f === "cod") {
      conditions.push({ payment_method: { $regex: /^cod$/i } });
    } else if (f === "mfs") {
      conditions.push({ payment_method: { $regex: /^(bkash|nagad)$/i } });
    } else if (f === "paid") {
      conditions.push({
        $or: [{ status: "success" }, { verified: true }],
      });
    }
  }

  if (status && status !== "all") {
    conditions.push({ status: String(status).trim() });
  }

  if (payment_method && payment_method !== "all") {
    conditions.push({ payment_method: String(payment_method).trim().toLowerCase() });
  }

  if (courier_status && courier_status !== "all") {
    if (courier_status === "ready" || courier_status === "not_dispatched") {
      conditions.push({
        $or: [
          { courier_status: { $exists: false } },
          { courier_status: null },
          { courier_status: "not_dispatched" },
          { courier_status: "ready" },
        ],
      });
    } else {
      conditions.push({ courier_status: String(courier_status).trim() });
    }
  }

  if (search && String(search).trim()) {
    const s = String(search).trim();
    const regex = new RegExp(s.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&"), "i");
    conditions.push({
      $or: [
        { invoice_number: regex },
        { "customer.name": regex },
        { "customer.phone": regex },
        { "customer.email": regex },
        { "customer.full_address": regex },
        { trx_id: regex },
        { consignment_id: regex },
        { coupon_code: regex },
      ],
    });
  }

  if (conditions.length === 0) return {};
  if (conditions.length === 1) return conditions[0];
  return { $and: conditions };
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Neutralize Excel/spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function ordersToCsv(orders) {
  const headers = [
    "Invoice Number",
    "Date",
    "Customer Name",
    "Phone",
    "Email",
    "District",
    "Upazila",
    "Address",
    "Items",
    "Subtotal",
    "Discount",
    "Coupon",
    "Total",
    "Payment Method",
    "TrxID",
    "Status",
    "Verified",
    "Courier Status",
    "Consignment ID",
    "Admin Notes",
  ];

  const rows = orders.map((o) => {
    const itemsSummary = Array.isArray(o.items)
      ? o.items
          .map((item) => {
            const name = item.name || item.title || item.productName || "Item";
            const variant = item.variant || item.typeName || item.subProductName || "";
            const qty = item.qty || item.quantity || 1;
            const price = item.price ?? "";
            return `${name}${variant ? ` (${variant})` : ""} x${qty}${price !== "" ? ` @${price}` : ""}`;
          })
          .join("; ")
      : "";

    const createdAt = o.created_at ? new Date(o.created_at).toISOString() : "";

    return [
      o.invoice_number || "",
      createdAt,
      o.customer?.name || "",
      o.customer?.phone || "",
      o.customer?.email || "",
      o.customer?.district || o.customer?.jela || "",
      o.customer?.upazila || o.customer?.upozela || "",
      o.customer?.full_address || o.customer?.address_detail || "",
      itemsSummary,
      o.subtotal ?? 0,
      o.discount_amount ?? 0,
      o.coupon_code || "",
      o.payment_amount ?? 0,
      o.payment_method || "",
      o.trx_id || "",
      o.status || "",
      o.verified ? "Yes" : "No",
      o.courier_status || "not_dispatched",
      o.consignment_id || "",
      o.admin_notes || "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  // UTF-8 BOM so Bangla text renders cleanly in Excel
  return "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
}

module.exports = async function handler(req, res) {
  setCors(req, res);
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    const ordersCol = await getOrdersCollection();

    // ==========================================
    // GET: Fetch orders with pagination, search, filters, or CSV export
    // ==========================================
    if (req.method === "GET") {
      const {
        invoice_number,
        search,
        filter,
        status,
        payment_method,
        courier_status,
        format,
        page = 1,
        limit = 50,
      } = req.query || {};

      // Single-order lookup by invoice_number (supports both customer-facing and admin order details)
      if (invoice_number && String(invoice_number).trim()) {
        let isAdmin = false;
        try {
          isAdmin = Boolean(verifyAdminRequest(req));
        } catch (_) {
          isAdmin = false;
        }

        const singleOrder = await ordersCol.findOne({ invoice_number: String(invoice_number).trim() });
        if (!singleOrder) return notFound(res, "Order not found");

        const normalizedOrder = normalizeOrderRecord(singleOrder, isAdmin);
        return ok(res, {
          count: 1,
          order: normalizedOrder,
          orders: [normalizedOrder],
        });
      }

      const adminUser = requireAdminAuth(req, res);
      if (!adminUser) return;

      const query = buildOrderQuery({ filter, search, status, payment_method, courier_status });

      // CSV export of all matching orders
      if (String(format || "").toLowerCase() === "csv") {
        const rawOrders = await ordersCol.find(query).sort({ created_at: -1 }).toArray();
        const orders = rawOrders.map((o) => normalizeOrderRecord(o, true));
        const csv = ordersToCsv(orders);
        const dateStamp = new Date().toISOString().slice(0, 10);

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="rawgadz-orders-${dateStamp}.csv"`);
        res.setHeader("Cache-Control", "no-store");
        return res.status(200).send(csv);
      }

      const numLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
      const numPage = Math.max(1, parseInt(page, 10) || 1);
      const skip = (numPage - 1) * numLimit;

      const [total, rawOrders] = await Promise.all([
        ordersCol.countDocuments(query),
        ordersCol.find(query).sort({ created_at: -1 }).skip(skip).limit(numLimit).toArray(),
      ]);

      const totalPages = Math.max(1, Math.ceil(total / numLimit));
      const orders = rawOrders.map((o) => normalizeOrderRecord(o, true));

      return ok(res, {
        count: orders.length,
        total,
        page: numPage,
        limit: numLimit,
        totalPages,
        orders,
      });
    }

    const adminUser = requireAdminAuth(req, res);
    if (!adminUser) return;

    // ==========================================
    // PATCH / PUT: Update Order Status & Details
    // ==========================================
    if (req.method === "PATCH" || req.method === "PUT") {
      const body = await parseBody(req);
      const { invoice_number, status, verified, trx_status, courier_status, admin_notes, customer } = body;

      if (!invoice_number) return badRequest(res, "invoice_number is required");

      const existingOrder = await ordersCol.findOne({ invoice_number });
      if (!existingOrder) return notFound(res, "Order not found");

      const updateFields = { updated_at: new Date() };

      if (status !== undefined) updateFields.status = String(status).trim();
      if (verified !== undefined) updateFields.verified = Boolean(verified);
      if (trx_status !== undefined) updateFields.trx_status = String(trx_status).trim();
      if (courier_status !== undefined) updateFields.courier_status = String(courier_status).trim();
      if (admin_notes !== undefined) updateFields.admin_notes = String(admin_notes).trim();

      if (customer && typeof customer === "object") {
        if (customer.name) updateFields["customer.name"] = customer.name;
        if (customer.phone) updateFields["customer.phone"] = customer.phone;
        if (customer.full_address) updateFields["customer.full_address"] = customer.full_address;
        if (customer.email) updateFields["customer.email"] = customer.email;
        if (customer.district || customer.jela) {
          const dist = String(customer.district || customer.jela).trim();
          updateFields["customer.district"] = dist;
          updateFields["customer.jela"] = dist;
        }
        if (customer.upazila || customer.upozela) {
          const upz = String(customer.upazila || customer.upozela).trim();
          updateFields["customer.upazila"] = upz;
          updateFields["customer.upozela"] = upz;
        }
        if (customer.address_detail) {
          updateFields["customer.address_detail"] = String(customer.address_detail).trim();
        }
      }

      const updated = await ordersCol.findOneAndUpdate(
        { invoice_number },
        { $set: updateFields },
        { returnDocument: "after" }
      );

      return ok(res, {
        message: "Order updated successfully",
        order: normalizeOrderRecord(updated, true)
      });
    }

    // ==========================================
    // DELETE: Delete Order
    // ==========================================
    if (req.method === "DELETE") {
      const body = await parseBody(req);
      const invoice_number = body.invoice_number || req.query?.invoice_number;
      if (!invoice_number) return badRequest(res, "invoice_number is required");

      const result = await ordersCol.deleteOne({ invoice_number });
      if (result.deletedCount === 0) return notFound(res, "Order not found");

      return ok(res, { message: `Order ${invoice_number} deleted successfully` });
    }

    return res.status(405).json({ success: false, error: "Method not allowed" });
  } catch (err) {
    return serverError(res, err);
  }
};
