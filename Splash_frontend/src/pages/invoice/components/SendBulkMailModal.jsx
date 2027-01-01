import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import html2pdf from "html2pdf.js";
import { useSendMail } from "../../../../backend/store/useSendMail.js";
import { generateInvoiceHTML } from "../../../utils/printHelpers.js";
import LoadingScreen from "../../../components/LoadingScreen.jsx";

const DEFAULT_BODY =
  "Sayın Yetkili,\n\nSeçili faturalar ekte PDF belgesi olarak bilgilerinize sunulmuştur.\n\nİyi çalışmalar dileriz.";

export default function SendBulkMailModal({
  isOpen,
  onClose,
  invoices = [],
  invoiceType,
  customers,
  company,
  onSuccess,
}) {
  const { sendMail, getLastMailLog, loading } = useSendMail();
  const [emails, setEmails] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState(DEFAULT_BODY);
  const [isConvertingPdf, setIsConvertingPdf] = useState(false);
  const [convertingProgress, setConvertingProgress] = useState({
    current: 0,
    total: 0,
  });

  useEffect(() => {
    if (!isOpen) return;

    if (invoices && invoices.length > 0) {
      setSubject(`${invoices.length} Adet Faturanız`);
    }

    const loadLastLog = async () => {
      const lastLog = await getLastMailLog();
      if (lastLog) {
        if (lastLog.to) setEmails(lastLog.to);
        if (lastLog.body) setBodyText(lastLog.body);
      }
    };

    loadLastLog();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSend = async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const currentInvoices = [...invoices];

    if (currentInvoices.length === 0) {
      toast.error("Gönderilecek fatura bulunamadı!");
      return;
    }

    if (!emails.trim()) {
      toast.error("En az bir e-posta adresi giriniz!");
      return;
    }

    try {
      setIsConvertingPdf(true);
      const attachments = [];

      for (let i = 0; i < currentInvoices.length; i++) {
        const inv = currentInvoices[i];
        setConvertingProgress({
          current: i + 1,
          total: currentInvoices.length,
        });

        const rawHtml = generateInvoiceHTML(
          inv,
          invoiceType,
          customers,
          company,
          true,
        );

        const mountWrapper = document.createElement("div");
        mountWrapper.style.position = "fixed";
        mountWrapper.style.top = "-10000px";
        mountWrapper.style.left = "-10000px";
        mountWrapper.style.zIndex = "-1";
        mountWrapper.style.pointerEvents = "none";
        mountWrapper.innerHTML = rawHtml;
        document.body.appendChild(mountWrapper);

        const targetNode =
          mountWrapper.querySelector("#invoice-render-box") || mountWrapper;
        await new Promise((res) => setTimeout(res, 200));

        const opt = {
          margin: [8, 8, 8, 8],
          filename: `${inv.fileNo || "Fatura"}.pdf`,
          image: { type: "jpeg", quality: 0.98 },
          html2canvas: {
            scale: 2,
            useCORS: true,
            logging: false,
            width: 794,
            scrollY: 0,
            scrollX: 0,
          },
          jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        };

        try {
          const dataUri = await html2pdf()
            .set(opt)
            .from(targetNode)
            .outputPdf("datauristring");
          const base64Data = dataUri.split(",")[1];
          attachments.push({
            fileName: `${inv.fileNo || `Fatura_${inv.id}`}.pdf`,
            base64Data: base64Data,
          });
        } finally {
          document.body.removeChild(mountWrapper);
        }
      }

      const formattedHtml = `
        <div style="font-family: Arial, sans-serif; color: #333; line-height: 1.6; font-size: 14px;">
          ${bodyText.replace(/\n/g, "<br/>")}
        </div>
      `;
      console.log("👉 [FRONTEND GİDEN EKLER]:", attachments);
      await sendMail({
        to: emails,
        subject: subject,
        body: bodyText,
        htmlContent: formattedHtml,
        attachments: attachments,
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message ||
        error?.response?.data?.message ||
        error?.message ||
        "Mail gönderilirken hata oluştu!";
      toast.error(backendErr);
    } finally {
      setIsConvertingPdf(false);
      setConvertingProgress({ current: 0, total: 0 });
    }
  };

  const isBusy = loading || isConvertingPdf;

  if (isBusy) {
    return createPortal(
      <div className="fixed inset-0 z-[1000000]">
        <LoadingScreen
          message={
            isConvertingPdf ? "FATURALAR HAZIRLANIYOR" : "MAİL GÖNDERİLİYOR"
          }
          subMessage={
            isConvertingPdf
              ? `Faturalar PDF formatına dönüştürülüyor (${convertingProgress.current} / ${convertingProgress.total})...`
              : "Faturalar ekleniyor ve e-posta sunucusuna iletiliyor, lütfen bekleyiniz..."
          }
        />
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="fixed modal-container inset-0 w-screen h-screen bg-black/85 backdrop-blur-md z-[999999] flex items-center justify-center p-4 select-none">
      <div className="bg-[#0f172a] border border-gray-800 p-8 rounded-[2.5rem] w-full max-w-lg shadow-2xl space-y-6 relative z-10">
        <div className="flex justify-between items-center">
          <div>
            <h3 className="text-xl font-bold text-white flex items-center gap-2">
              ✉️ Toplu E-Posta Gönder
            </h3>
            <p className="text-xs text-blue-400 mt-1">
              {invoices.length} adet fatura tek e-postaya eklenecektir.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-500 hover:text-white text-2xl transition"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          <div>
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
              Alıcı E-Posta Adresleri
            </label>
            <input
              type="text"
              required
              placeholder="ornek@mail.com; muhasebe@firma.com"
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              className="w-full bg-gray-800/60 border border-gray-700 rounded-xl px-4 py-3 text-white text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
              Konu
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full bg-gray-800/60 border border-gray-700 rounded-xl px-4 py-3 text-white text-sm outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
              Açıklama / Mesaj Metni
            </label>
            <textarea
              rows={4}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              className="w-full bg-gray-800/60 border border-gray-700 rounded-xl px-4 py-3 text-white text-sm outline-none focus:border-blue-500 resize-none"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 bg-gray-800 text-gray-400 font-bold rounded-xl hover:bg-gray-700 transition"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="flex-1 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold rounded-xl transition shadow-lg flex items-center justify-center gap-2"
            >
              {isBusy ? (
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  <span className="text-xs">
                    {isConvertingPdf
                      ? `PDF Hazırlanıyor (${convertingProgress.current}/${convertingProgress.total})...`
                      : "Gönderiliyor..."}
                  </span>
                </div>
              ) : (
                `Gönder (${invoices.length} Ek)`
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
