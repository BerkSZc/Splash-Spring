import { useEffect, useState } from "react";
import { useYear } from "../../../context/YearContext";
import { useTenant } from "../../../context/TenantContext.jsx";
import { useCompany } from "../../../../backend/store/useCompany.js";
import toast from "react-hot-toast";
import { useVoucher } from "../../../../backend/store/useVoucher.js";
import { useAuthentication } from "../../../../backend/store/useAuthentication.js";

const isTopMarginValid = (value) => {
  const margin = Number(value || 0);
  return margin >= 0 && margin <= 15;
};

export const useTransferLogic = () => {
  const { year, years, changeYear, addYear, setYears, removeYear } = useYear();
  const { tenant, changeTenant } = useTenant();
  const {
    addCompany,
    getAllCompanies,
    companies,
    addYearToCompany,
    getAllYearByCompanyId,
    deleteYear,
    editCompany,
    switchCompany,
    loading: companiesLoading,
  } = useCompany();
  const { transferAllBalances, loading: vouchersLoading } = useVoucher();
  const { isAuthenticated } = useAuthentication();

  const [newYear, setNewYear] = useState("");
  const [shouldTransfer, setShouldTransfer] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmCheck, setConfirmCheck] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmDeleteCheck, setConfirmDeleteCheck] = useState(false);
  const [editingCompany, setEditingCompany] = useState(null);
  const [showCompanyForm, setShowCompanyForm] = useState(false);

  const [newCompData, setNewCompData] = useState({
    id: "",
    name: "",
    companyAddress: "",
    vdNo: "",
    invoiceDescription: "",
    invoiceTopMargin: "",
  });

  useEffect(() => {
    if (editingCompany) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "unset";
    }

    return () => {
      document.body.style.overflow = "unset";
    };
  }, [editingCompany]);

  useEffect(() => {
    let ignore = false;
    const fetchData = async () => {
      try {
        await getAllCompanies();
        if (ignore) return;
      } catch (error) {
        const backendErr =
          error?.response?.data?.exception?.message || "Bilinmeyen Hata";
        toast.error(backendErr);
      }
    };
    fetchData();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    let ignore = false;
    const fetchYears = async () => {
      const selectedCompany = companies?.find((c) => c.schemaName === tenant);
      try {
        if (selectedCompany?.id) {
          const data = await getAllYearByCompanyId(selectedCompany.id);
          if (!ignore) {
            setYears((Array.isArray(data) ? data : []).map((y) => y.yearValue));
          }
        } else {
          setYears([]);
        }
      } catch (error) {
        const backendErr =
          error?.response?.data?.exception?.message || "Bilinmeyen Hata";
        toast.error(backendErr);
      }
    };
    fetchYears();
    return () => {
      ignore = true;
    };
  }, [tenant, companies]);

  const handleAddYearClick = async () => {
    if (!newYear.trim()) return toast.error("Lütfen yıl girişi yapın!");
    if ((Array.isArray(years) ? years : []).includes(Number(newYear)))
      return toast.error("Bu mali yıl mevcut");
    if (Number(year) + 1 !== Number(newYear)) {
      return await confirmAndAddYear(false);
    }
    setIsModalOpen(true);
  };

  const confirmAndAddYear = async () => {
    setIsModalOpen(false);
    setConfirmCheck(false);
    const selectedCompany = companies?.find((c) => c.schemaName === tenant);
    if (!selectedCompany) return toast.error("Lütfen Bir şirket seçin");

    try {
      if (Number(year) + 1 !== Number(newYear)) {
        await addYearToCompany(selectedCompany.id, Number(newYear));
        await addYear(Number(newYear));
        setNewYear("");
        toast.success("Mali yıl eklendi");
        return;
      }
      await transferAllBalances(Number(newYear), tenant);
      await addYearToCompany(selectedCompany.id, Number(newYear));
      await addYear(Number(newYear));
      setNewYear("");
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message || "Bilinmeyen Hata";
      toast.error(backendErr);
    }
  };

  const handleStartEdit = (company) => {
    setEditingCompany({
      schemaName: company.schemaName,
      name: company.name || "",
      companyAddress: company.companyAddress || "",
      vdNo: company.vdNo || "",
      invoiceDescription: company.invoiceDescription || "",
      invoiceTopMargin: company.invoiceTopMargin ?? 0,
    });
  };

  const handleUpdateCompany = async () => {
    if (!editingCompany.name) return toast.error("Şirket adı boş olamaz");
    if (!isTopMarginValid(editingCompany.invoiceTopMargin))
      return toast.error("Fatura üst boşluğu 0 ile 15 cm arasında olmalı");

    const payload = {
      schemaName: editingCompany.schemaName,
      name: editingCompany.name,
      companyAddress: editingCompany.companyAddress,
      vdNo: editingCompany.vdNo,
      invoiceDescription: editingCompany.invoiceDescription,
      invoiceTopMargin: Number(editingCompany.invoiceTopMargin) || 0,
    };

    try {
      await editCompany(payload);
      toast.success("Şirket bilgileri güncellendi");
      setEditingCompany(null);
      await getAllCompanies();
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message || "Güncelleme başarısız";
      toast.error(backendErr);
    }
  };

  const handleDeleteYear = async (targetYear) => {
    const selectedCompany = companies?.find((c) => c.schemaName === tenant);
    if (!selectedCompany) {
      toast.error("Lütfen bir şirket seçin");
    }
    try {
      await deleteYear(selectedCompany.id, targetYear);
      removeYear(targetYear);
      handleCloseDelete();
      toast.success(`${targetYear} mali yılı ve ilişkili tüm veriler silindi`);
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message || "Bilinmeyen Hata";
      toast.error(backendErr);
    }
  };

  const handleCreateCompany = async () => {
    if (!newCompData.name) return toast.error("Lütfen şirket adını doldurun");
    if (!isTopMarginValid(newCompData.invoiceTopMargin))
      return toast.error("Fatura üst boşluğu 0 ile 15 cm arasında olmalı");

    const currentTenant = localStorage.getItem("tenant");
    const source =
      currentTenant && currentTenant !== "undefined" ? currentTenant : "splash";

    try {
      await addCompany({
        ...newCompData,
        invoiceTopMargin: Number(newCompData.invoiceTopMargin) || 0,
        sourceSchema: source,
      });
      setNewCompData({
        id: "",
        name: "",
        companyAddress: "",
        vdNo: "",
        invoiceDescription: "",
        invoiceTopMargin: "",
      });
      setShowCompanyForm(false);
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message || "Bilinmeyen Hata";
      toast.error(backendErr);
    }
  };

  const handleCloseDelete = () => {
    setDeleteTarget(null);
    setConfirmDeleteCheck(false);
  };

  const handleGoToCompany = async (companyId) => {
    try {
      const data = await switchCompany(companyId);

      changeTenant(data.schemaName);
      if (data.yearValue) {
        changeYear(data.yearValue);
      }
    } catch (error) {
      const backendErr =
        error?.response?.data?.exception?.message || "Bilinmeyen Hata";

      toast.error(backendErr);
    }
  };

  const isLoading = companiesLoading || vouchersLoading;

  return {
    state: {
      year,
      years,
      tenant,
      companies,
      newYear,
      newCompData,
      shouldTransfer,
      isModalOpen,
      confirmCheck,
      deleteTarget,
      confirmDeleteCheck,
      isLoading,
      isAuthenticated,
      editingCompany,
      showCompanyForm,
    },
    handlers: {
      changeYear,
      setNewYear,
      setNewCompData,
      handleAddYearClick,
      confirmAndAddYear,
      setIsModalOpen,
      handleCreateCompany,
      handleCloseDelete,
      handleDeleteYear,
      setShouldTransfer,
      setConfirmCheck,
      setDeleteTarget,
      setConfirmDeleteCheck,
      handleUpdateCompany,
      handleStartEdit,
      setEditingCompany,
      handleGoToCompany,
      setShowCompanyForm,
    },
  };
};
