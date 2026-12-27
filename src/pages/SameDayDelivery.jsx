import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { collection, addDoc } from 'firebase/firestore';
import {
  User,
  MapPin,
  Package,
  Truck,
  Clock,
  ArrowLeft,
  CheckCircle,
  ChevronRight,
  Info
} from 'lucide-react';
import { handleGlobalPayment } from '../utils/paymentService';

const SameDayDelivery = () => {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [booked, setBooked] = useState(false);

  const [availableRates, setAvailableRates] = useState([]);
  const [selectedRate, setSelectedRate] = useState(null);

  const n8nUrl =
    "https://compiled-literary-psychology-contributor.trycloudflare.com/webhook/apni-manzil-hyperlocal";

  const [formData, setFormData] = useState({
    senderName: '',
    senderMobile: '',
    pickupAddress: '',
    pickupPincode: '',
    pickupCity: '',
    pickupState: '',

    pickupLat: '',
    pickupLng: '',

    receiverName: '',
    receiverMobile: '',
    deliveryAddress: '',
    deliveryPincode: '',
    deliveryCity: '',
    deliveryState: '',

    deliveryLat: '',
    deliveryLng: '',

    packageType: 'Parcel',
    itemName: '',
    weight: '0.5',
    length: '',
    breadth: '',
    height: '',
    packageValue: '100',
    channelOrderId: '',

    vehicleType: 'Bike',
    deliverySpeed: 'Same Day',
    scheduledTime: '',
    paymentMethod: 'Prepaid'
  });

  /* =========================================================
     HELPER FUNCTIONS
  ========================================================= */

  const getRatePrice = (rate) => {
    return Number(
      rate?.fare ??
      rate?.price ??
      rate?.rate ??
      rate?.total_charge ??
      rate?.total_freight ??
      0
    );
  };

  const getRatePartner = (rate) => {
    return (
      rate?.partner ||
      rate?.courierName ||
      rate?.courier_name ||
      rate?.serviceName ||
      rate?.name ||
      'Express Partner'
    );
  };

  const getCourierId = (rate) => {
    return (
      rate?.courierId ??
      rate?.courier_id ??
      null
    );
  };

  /*
    BigShip rate response मध्ये vehicle_type येतो.
    Place Order API मध्ये vehicleModeId लागतो.
  */
  const getVehicleModeId = (rate) => {
    return (
      rate?.vehicleModeId ??
      rate?.vehicle_mode_id ??
      rate?.vehicle_type ??
      null
    );
  };

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  /* =========================================================
     GEOCODING
  ========================================================= */

  const fetchLatLongHelper = async (
    address,
    city,
    pincode
  ) => {
    try {
      const query =
        `${address || ''}, ${city || ''}, ${pincode || ''}`.trim();

      if (
        query.replace(/[, ]+/g, '').length === 0
      ) {
        return {
          lat: '',
          lng: ''
        };
      }

      let response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
          query
        )}`
      );

      let data = await response.json();

      if (
        (!data || data.length === 0) &&
        pincode
      ) {
        response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&postalcode=${encodeURIComponent(
            pincode
          )}&country=India`
        );

        data = await response.json();
      }

      if (
        data &&
        data.length > 0
      ) {
        return {
          lat: data[0].lat,
          lng: data[0].lon
        };
      }
    } catch (error) {
      console.error(
        "Geocoding Fetch Error:",
        error
      );
    }

    return {
      lat: '',
      lng: ''
    };
  };

  /* =========================================================
     FETCH LIVE RATES
  ========================================================= */

  const handleFetchRatesClick = async () => {
    if (
      !formData.pickupPincode ||
      !formData.deliveryPincode
    ) {
      alert(
        "Please fill complete pickup and delivery Pincodes."
      );
      return;
    }

    setLoading(true);

    try {
      let currentFormData = {
        ...formData
      };

      /* Pickup coordinates */

      if (!currentFormData.pickupLat) {
        const pCoords =
          await fetchLatLongHelper(
            currentFormData.pickupAddress,
            currentFormData.pickupCity,
            currentFormData.pickupPincode
          );

        currentFormData.pickupLat =
          pCoords.lat;

        currentFormData.pickupLng =
          pCoords.lng;
      }

      /* Delivery coordinates */

      if (!currentFormData.deliveryLat) {
        const dCoords =
          await fetchLatLongHelper(
            currentFormData.deliveryAddress,
            currentFormData.deliveryCity,
            currentFormData.deliveryPincode
          );

        currentFormData.deliveryLat =
          dCoords.lat;

        currentFormData.deliveryLng =
          dCoords.lng;
      }

      setFormData(currentFormData);

      const ratePayload = {
        action: "check_rates",
        serviceType: "Hyperlocal",
        ...currentFormData,
        timestamp:
          new Date().toISOString()
      };

      const response = await fetch(
        n8nUrl,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(ratePayload)
        }
      );

      if (!response.ok) {
        throw new Error(
          `Rate request failed: ${response.status}`
        );
      }

      const result =
        await response.json();

      console.log(
        "Hyperlocal Rate Response:",
        result
      );

      let ratesList = [];

      if (
        result &&
        Array.isArray(result.rates)
      ) {
        ratesList = result.rates;
      } else if (
        Array.isArray(result)
      ) {
        ratesList = result;
      } else if (
        result &&
        result.data &&
        Array.isArray(result.data)
      ) {
        ratesList = result.data;
      }

      /* =====================================================
         IMPORTANT:
         प्रत्येक rate ला unique frontend ID देतो.
         यामुळे same partner असले तरी फक्त selected card
         select होईल.
      ===================================================== */

      const normalizedRates =
        ratesList.map(
          (rate, index) => ({
            ...rate,

            _rateId:
              `${getRatePartner(rate)}-` +
              `${getCourierId(rate) ?? 'na'}-` +
              `${getVehicleModeId(rate) ?? 'na'}-` +
              `${getRatePrice(rate)}-` +
              `${index}`
          })
        );

      if (
        normalizedRates.length > 0
      ) {
        setAvailableRates(
          normalizedRates
        );

        /* जुना selection clear */

        setSelectedRate(null);

        alert(
          "Live rates fetched successfully!"
        );
      } else {
        setAvailableRates([]);
        setSelectedRate(null);

        alert(
          "No rates received from server."
        );
      }
    } catch (error) {
      console.error(
        "Rate Check Error:",
        error
      );

      alert(
        "Unable to fetch live rates from webhook. Please try again."
      );

      setAvailableRates([]);
      setSelectedRate(null);
    } finally {
      setLoading(false);
    }
  };

  /* =========================================================
     FINAL BOOKING
  ========================================================= */

  const handleFinalBooking = async (e) => {
    e.preventDefault();

    if (!selectedRate) {
      alert(
        "Please fetch live rates and select a delivery service option first!"
      );
      return;
    }

    const servicePrice =
      getRatePrice(selectedRate);

    if (
      !servicePrice ||
      servicePrice <= 0
    ) {
      alert(
        "Selected service price is invalid."
      );
      return;
    }

    const serviceName =
      getRatePartner(selectedRate);

    if (
      formData.paymentMethod ===
      'Prepaid'
    ) {
      handleGlobalPayment({
        amount: servicePrice,

        serviceName:
          `Hyperlocal Delivery (${serviceName})`,

        customerName:
          formData.senderName,

        customerEmail:
          "help@apnimanzil.co.in",

        customerPhone:
          formData.senderMobile,

        onSuccess:
          async (paymentId) => {
            await executeBookingAfterPayment({
              razorpayPaymentId:
                paymentId,

              paymentStatus:
                "Paid"
            });
          },

        onFailure:
          (error) => {
            alert(
              `Payment Failed: ${
                error?.description ||
                "Transaction cancelled"
              }`
            );
          }
      });
    } else {
      await executeBookingAfterPayment({
        razorpayPaymentId:
          "COD",

        paymentStatus:
          "Pending COD"
      });
    }
  };

  /* =========================================================
     EXECUTE BOOKING AFTER PAYMENT
  ========================================================= */

  const executeBookingAfterPayment =
    async (paymentInfo) => {
      setLoading(true);

      try {
        let currentFormData = {
          ...formData
        };

        /* Pickup coordinates */

        if (
          !currentFormData.pickupLat
        ) {
          const pCoords =
            await fetchLatLongHelper(
              currentFormData.pickupAddress,
              currentFormData.pickupCity,
              currentFormData.pickupPincode
            );

          currentFormData.pickupLat =
            pCoords.lat;

          currentFormData.pickupLng =
            pCoords.lng;
        }

        /* Delivery coordinates */

        if (
          !currentFormData.deliveryLat
        ) {
          const dCoords =
            await fetchLatLongHelper(
              currentFormData.deliveryAddress,
              currentFormData.deliveryCity,
              currentFormData.deliveryPincode
            );

          currentFormData.deliveryLat =
            dCoords.lat;

          currentFormData.deliveryLng =
            dCoords.lng;
        }

        /* =====================================================
           BIGSHIP VALUES
        ===================================================== */

        const selectedCourierId =
          getCourierId(
            selectedRate
          );

        const selectedVehicleModeId =
          getVehicleModeId(
            selectedRate
          );

        const selectedFare =
          getRatePrice(
            selectedRate
          );

        const selectedPartner =
          getRatePartner(
            selectedRate
          );

        /* =====================================================
           BOOKING PAYLOAD
        ===================================================== */

        const bookingPayload = {
          ...currentFormData,

          action:
            "book_order",

          serviceType:
            "Hyperlocal",

          partner:
            selectedPartner,

          fare:
            selectedFare,

          /* BigShip booking values */

          courierId:
            selectedCourierId,

          vehicleModeId:
            selectedVehicleModeId,

          /* Full selected rate */

          selectedRate:
            selectedRate,

          /* Payment */

          paymentId:
            paymentInfo.razorpayPaymentId,

          paymentStatus:
            paymentInfo.paymentStatus,

          paymentDetails:
            paymentInfo,

          status:
            "Booking Requested",

          timestamp:
            new Date().toISOString()
        };

        console.log(
          "FINAL BOOKING PAYLOAD:",
          bookingPayload
        );

        /* =====================================================
           SAVE FIRESTORE
        ===================================================== */

        await addDoc(
          collection(
            db,
            "same_day_bookings"
          ),
          bookingPayload
        );

        /* =====================================================
           SEND TO N8N
        ===================================================== */

        const bookingResponse =
          await fetch(
            n8nUrl,
            {
              method: 'POST',

              headers: {
                'Content-Type':
                  'application/json'
              },

              body:
                JSON.stringify(
                  bookingPayload
                )
            }
          );

        if (
          !bookingResponse.ok
        ) {
          throw new Error(
            `Booking webhook failed: ${bookingResponse.status}`
          );
        }

        let bookingResult = {};

        try {
          bookingResult =
            await bookingResponse.json();
        } catch {
          bookingResult = {};
        }

        console.log(
          "Booking Response:",
          bookingResult
        );

        /* Provider / n8n failure check */

        if (
          bookingResult?.success ===
          false ||
          bookingResult?.status ===
          false
        ) {
          throw new Error(
            bookingResult?.message ||
            bookingResult?.error ||
            "Provider booking failed."
          );
        }

        /* Only after successful webhook response */

        setBooked(true);
      } catch (error) {
        console.error(
          "Booking Error:",
          error
        );

        alert(
          "Booking Error: " +
          error.message
        );
      } finally {
        setLoading(false);
      }
    };

  /* =========================================================
     BOOKING SUCCESS SCREEN
  ========================================================= */

  if (booked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6 text-center">
        <div className="bg-white p-10 rounded-[3rem] shadow-xl space-y-4 border border-green-100">

          <CheckCircle
            size={80}
            className="mx-auto text-green-500 animate-bounce"
          />

          <h1 className="text-3xl font-[950] italic uppercase">
            Booking Confirmed!
          </h1>

          <p className="font-bold text-slate-500">
            Your shipment request has been recorded.
            Logistics partner will arrive shortly.
          </p>

          <button
            type="button"
            onClick={() =>
              navigate('/')
            }
            className="bg-[#002D5E] text-white px-10 py-4 rounded-2xl font-black uppercase tracking-widest transition hover:scale-105 cursor-pointer"
          >
            Go To Home
          </button>

        </div>
      </div>
    );
  }

  /* =========================================================
     MAIN UI
  ========================================================= */

  return (
    <div className="min-h-screen bg-slate-50 pb-20 font-sans">

      {/* HEADER */}

      <div className="bg-black text-white p-6 flex items-center justify-between sticky top-[72px] lg:top-[108px] z-30">

        <button
          type="button"
          onClick={() =>
            navigate(-1)
          }
          className="p-2 bg-white/10 rounded-full cursor-pointer"
        >
          <ArrowLeft size={20} />
        </button>

        <h1 className="text-lg font-black italic uppercase tracking-tighter">
          Quick Bike{" "}
          <span className="text-blue-400">
            Delivery
          </span>
        </h1>

        <div className="w-10"></div>

      </div>

      <div className="max-w-2xl mx-auto p-4 pt-8">

        <form
          onSubmit={handleFinalBooking}
          className="space-y-8"
        >

          {/* =================================================
              PICKUP
          ================================================= */}

          <section className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">

            <h2 className="flex items-center gap-2 font-black uppercase text-sm mb-6 text-blue-600">
              <User size={18} />
              PICKUP
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              <input
                name="senderName"
                placeholder="Pickup Contact Name *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="senderMobile"
                placeholder="Pickup Contact Number *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="pickupAddress"
                placeholder="Pickup Address *"
                required
                className="form-input md:col-span-2"
                onChange={handleChange}
              />

              <input
                name="pickupPincode"
                placeholder="Pickup Pincode *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="pickupCity"
                placeholder="Pickup City *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="pickupState"
                placeholder="Pickup State *"
                required
                className="form-input md:col-span-2"
                onChange={handleChange}
              />

              <div className="flex flex-col gap-1">

                <label className="text-[10px] font-bold text-slate-400 uppercase italic">
                  Pickup Latitude
                </label>

                <input
                  name="pickupLat"
                  value={formData.pickupLat}
                  placeholder="Auto Latitude"
                  className="form-input bg-slate-100"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1">

                <label className="text-[10px] font-bold text-slate-400 uppercase italic">
                  Pickup Longitude
                </label>

                <input
                  name="pickupLng"
                  value={formData.pickupLng}
                  placeholder="Auto Longitude"
                  className="form-input bg-slate-100"
                  onChange={handleChange}
                />

              </div>

            </div>
          </section>

          {/* =================================================
              DROP
          ================================================= */}

          <section className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">

            <h2 className="flex items-center gap-2 font-black uppercase text-sm mb-6 text-green-600">
              <MapPin size={18} />
              DROP
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              <input
                name="receiverName"
                placeholder="Receiver Name *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="receiverMobile"
                placeholder="Receiver Mobile Number *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="deliveryAddress"
                placeholder="Drop Address *"
                required
                className="form-input md:col-span-2"
                onChange={handleChange}
              />

              <input
                name="deliveryPincode"
                placeholder="Drop Pincode *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="deliveryCity"
                placeholder="Drop City *"
                required
                className="form-input"
                onChange={handleChange}
              />

              <input
                name="deliveryState"
                placeholder="Drop State *"
                required
                className="form-input md:col-span-2"
                onChange={handleChange}
              />

              <div className="flex flex-col gap-1">

                <label className="text-[10px] font-bold text-slate-400 uppercase italic">
                  Drop Latitude
                </label>

                <input
                  name="deliveryLat"
                  value={formData.deliveryLat}
                  placeholder="Auto Latitude"
                  className="form-input bg-slate-100"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1">

                <label className="text-[10px] font-bold text-slate-400 uppercase italic">
                  Drop Longitude
                </label>

                <input
                  name="deliveryLng"
                  value={formData.deliveryLng}
                  placeholder="Auto Longitude"
                  className="form-input bg-slate-100"
                  onChange={handleChange}
                />

              </div>

            </div>
          </section>

          {/* =================================================
              PACKAGE
          ================================================= */}

          <section className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100">

            <h2 className="flex items-center gap-2 font-black uppercase text-sm mb-6 text-amber-600">
              <Package size={18} />
              PACKAGE
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              <div className="flex flex-col gap-1 md:col-span-2">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Package Type *
                </label>

                <select
                  name="packageType"
                  className="form-input font-bold"
                  onChange={handleChange}
                  defaultValue="Parcel"
                >
                  <option value="Electronics">
                    Electronics
                  </option>

                  <option value="Clothes">
                    Clothes
                  </option>

                  <option value="Medicines">
                    Medicines
                  </option>

                  <option value="Food">
                    Food
                  </option>

                  <option value="Documents">
                    Documents
                  </option>

                  <option value="Groceries">
                    Groceries
                  </option>

                  <option value="Loose Goods">
                    Loose Goods
                  </option>

                  <option value="Parcel">
                    Others / General Parcel
                  </option>

                </select>

              </div>

              <input
                name="itemName"
                placeholder="Item / Package Name *"
                required
                className="form-input md:col-span-2"
                onChange={handleChange}
              />

              <div className="flex flex-col gap-1">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Weight (kg) *
                </label>

                <input
                  name="weight"
                  type="number"
                  step="0.1"
                  placeholder="Weight e.g. 0.5"
                  required
                  className="form-input"
                  defaultValue="0.5"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Declared Value (₹) *
                </label>

                <input
                  name="packageValue"
                  type="number"
                  placeholder="Value in INR"
                  required
                  className="form-input"
                  defaultValue="100"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Length (cm)
                </label>

                <input
                  name="length"
                  type="number"
                  placeholder="Length (cm)"
                  className="form-input"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Breadth (cm)
                </label>

                <input
                  name="breadth"
                  type="number"
                  placeholder="Breadth (cm)"
                  className="form-input"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1 md:col-span-2">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Height (cm)
                </label>

                <input
                  name="height"
                  type="number"
                  placeholder="Height (cm)"
                  className="form-input"
                  onChange={handleChange}
                />

              </div>

              <div className="flex flex-col gap-1 md:col-span-2">

                <label className="text-xs font-bold text-slate-400 uppercase italic">
                  Channel Order ID (Optional)
                </label>

                <input
                  name="channelOrderId"
                  placeholder="e.g. AM_78361"
                  className="form-input"
                  onChange={handleChange}
                />

              </div>

            </div>
          </section>

          {/* =================================================
              DELIVERY OPTIONS
          ================================================= */}

          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">

            <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">

              <h2 className="flex items-center gap-2 font-black uppercase text-[10px] mb-4 text-slate-400 italic">
                Vehicle Category
              </h2>

              <select
                name="vehicleType"
                className="form-input font-black"
                onChange={handleChange}
              >
                <option value="Bike">
                  2-Wheeler / Bike
                </option>

                <option value="Auto">
                  Auto (5-50 kg)
                </option>

                <option value="Truck">
                  Truck (50+ kg)
                </option>

              </select>

            </div>

            <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">

              <h2 className="flex items-center gap-2 font-black uppercase text-[10px] mb-4 text-slate-400 italic">
                Delivery Operational Speed
              </h2>

              <select
                name="deliverySpeed"
                className="form-input font-black"
                onChange={handleChange}
              >
                <option value="Express">
                  Express (2-3 hrs)
                </option>

                <option value="Same Day">
                  Same Day (6-8 hrs)
                </option>

                <option value="Scheduled">
                  Scheduled
                </option>

              </select>

            </div>

          </section>

          {/* =================================================
              SCHEDULED
          ================================================= */}

          {formData.deliverySpeed ===
            'Scheduled' && (
            <section className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 animate-fadeIn">

              <h2 className="flex items-center gap-2 font-black uppercase text-sm mb-4 text-purple-600">
                <Clock size={18} />
                Select Scheduled Pickup Date & Time
              </h2>

              <input
                type="datetime-local"
                name="scheduledTime"
                required
                className="form-input font-bold"
                onChange={handleChange}
              />

            </section>
          )}

          {/* =================================================
              FETCH RATES
          ================================================= */}

          <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 flex items-center justify-between">

            <div className="flex items-center gap-2 text-[#002D5E] font-black uppercase text-sm">
              <Info size={18} />
              Calculate Rates
            </div>

            <button
              type="button"
              onClick={
                handleFetchRatesClick
              }
              disabled={loading}
              className="bg-blue-600 text-white text-sm font-black uppercase px-6 py-3 rounded-2xl hover:bg-blue-700 transition shadow-md disabled:opacity-50 cursor-pointer"
            >
              {loading
                ? "Fetching Location & Rates..."
                : "[ CHECK LIVE RATE ]"}
            </button>

          </div>

          {/* =================================================
              RATE SELECTION
          ================================================= */}

          {availableRates.length >
            0 && (

            <section className="bg-white rounded-3xl p-6 shadow-sm border border-blue-100 animate-fadeIn space-y-4">

              <div className="flex items-center justify-between">

                <h2 className="font-black uppercase text-xs text-blue-600 italic">
                  Select Delivery Service & Rate *
                </h2>

                <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-3 py-1 rounded-full">
                  {availableRates.length} Options Available
                </span>

              </div>

              <div className="space-y-3">

                {availableRates.map(
                  (rate) => {

                    const serviceTitle =
                      getRatePartner(
                        rate
                      );

                    const servicePrice =
                      getRatePrice(
                        rate
                      );

                    const serviceEta =
                      rate?.tracking_awb
                        ? `AWB: ${rate.tracking_awb}`
                        : (
                            rate?.eta ||
                            rate?.delivery_time ||
                            rate?.estimatedTime ||
                            "Standard Delivery"
                          );

                    const courierId =
                      getCourierId(
                        rate
                      );

                    const vehicleModeId =
                      getVehicleModeId(
                        rate
                      );

                    /*
                      IMPORTANT:
                      फक्त _rateId compare करतो.
                      partner compare करत नाही.
                    */

                    const isSelected =
                      selectedRate?._rateId ===
                      rate._rateId;

                    return (

                      <div
                        key={rate._rateId}
                        onClick={() =>
                          setSelectedRate(
                            rate
                          )
                        }
                        className={`p-5 rounded-2xl border-2 cursor-pointer flex items-center justify-between transition-all ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/70 shadow-md ring-2 ring-blue-400/30'
                            : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                        }`}
                      >

                        <div className="flex items-center gap-3">

                          <div
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                              isSelected
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {isSelected && (
                              <div className="w-2 h-2 bg-white rounded-full"></div>
                            )}
                          </div>

                          <div>

                            <h4 className="font-black text-[#002D5E] text-sm uppercase tracking-wide">
                              {serviceTitle}
                            </h4>

                            <p className="text-xs text-slate-500 font-bold mt-0.5 flex items-center gap-1">
                              <Clock
                                size={12}
                                className="text-slate-400"
                              />

                              <span className="text-slate-700">
                                {serviceEta}
                              </span>
                            </p>

                            {/* BigShip vehicle information */}

                            {rate?.capacity && (
                              <p className="text-[11px] text-slate-500 font-bold mt-1">
                                Capacity:{" "}
                                {rate.capacity}
                              </p>
                            )}

                            {rate?.planName && (
                              <p className="text-[11px] text-slate-500 font-bold">
                                Plan:{" "}
                                {rate.planName}
                              </p>
                            )}

                            {courierId && (
                              <p className="text-[10px] text-slate-400 mt-1">
                                Courier ID:{" "}
                                {courierId}
                                {" • "}
                                Vehicle Mode:{" "}
                                {vehicleModeId ?? "N/A"}
                              </p>
                            )}

                          </div>
                        </div>

                        <div className="text-right">

                          <span className="text-xl font-[950] text-blue-600">
                            ₹
                            {servicePrice}
                          </span>

                        </div>

                      </div>
                    );
                  }
                )}

              </div>

            </section>
          )}

          {/* =================================================
              PAYMENT
          ================================================= */}

          <div className="bg-[#002D5E] rounded-[2.5rem] p-8 text-white shadow-2xl overflow-hidden relative">

            <div className="relative z-10">

              <h2 className="flex items-center gap-2 font-black uppercase text-[10px] mb-4 opacity-60 italic">
                Payment Method *
              </h2>

              <div className="flex gap-4 mb-6">

                <button
                  type="button"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      paymentMethod:
                        'Prepaid'
                    })
                  }
                  className={`flex-1 py-3 rounded-xl font-bold border-2 transition-all cursor-pointer ${
                    formData.paymentMethod ===
                    'Prepaid'
                      ? 'bg-white text-blue-900 border-white'
                      : 'border-white/20'
                  }`}
                >
                  Prepaid (Online)
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      paymentMethod:
                        'COD'
                    })
                  }
                  className={`flex-1 py-3 rounded-xl font-bold border-2 transition-all cursor-pointer ${
                    formData.paymentMethod ===
                    'COD'
                      ? 'bg-white text-blue-900 border-white'
                      : 'border-white/20'
                  }`}
                >
                  Pay On Delivery
                </button>

              </div>

              <button
                type="submit"
                disabled={
                  loading ||
                  !selectedRate
                }
                className="w-full bg-orange-500 text-white py-5 rounded-2xl font-[950] uppercase tracking-[2px] shadow-xl hover:bg-orange-600 transition flex items-center justify-center gap-3 active:scale-95 disabled:opacity-50 cursor-pointer"
              >

                {loading
                  ? "Processing..."
                  : selectedRate
                  ? `Pay ₹${getRatePrice(
                      selectedRate
                    )} & Confirm Booking`
                  : "Select Service & Rate First"}

                <ChevronRight
                  size={20}
                />

              </button>

            </div>

            <Truck
              className="absolute -bottom-10 -right-10 text-white/5"
              size={250}
            />

          </div>

        </form>
      </div>

      {/* =====================================================
          STYLES
      ===================================================== */}

      <style jsx>{`
        .form-input {
          width: 100%;
          padding: 1rem 1.25rem;
          background: #f8fafc;
          border-radius: 1rem;
          border: none;
          font-weight: 600;
          font-size: 0.875rem;
          outline: none;
          transition: all 0.2s;
        }

        .form-input:focus {
          box-shadow: 0 0 0 3px
            rgba(59, 130, 246, 0.2);
          background: #fff;
        }
      `}</style>

    </div>
  );
};

export default SameDayDelivery;