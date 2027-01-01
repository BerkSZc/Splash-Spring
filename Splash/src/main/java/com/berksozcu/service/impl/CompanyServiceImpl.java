package com.berksozcu.service.impl;

import com.berksozcu.dto.company.CompanyDto;
import com.berksozcu.dto.company.YearDto;
import com.berksozcu.entites.company.Company;
import com.berksozcu.entites.company.Year;
import com.berksozcu.entites.user.User;
import com.berksozcu.exception.BaseException;
import com.berksozcu.exception.ErrorMessage;
import com.berksozcu.exception.MessageType;
import com.berksozcu.repository.*;
import com.berksozcu.service.ICompanyService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.sql.DataSource;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

//Şirket oluştururken oluştucak şemayı ve kopyalancak tabloları oluşturduğumuz sınıf
@Service
@Transactional
public class CompanyServiceImpl implements ICompanyService {
    private static final BigDecimal MAX_INVOICE_TOP_MARGIN = BigDecimal.valueOf(15);

    @Autowired
    private DataSource dataSource;

    @Autowired
    private CompanyRepository companyRepository;

    @Autowired
    private YearRepository yearRepository;

    @Autowired
    private InvoiceRepository invoiceRepository;

    @Autowired
    private PayrollRepository payrollRepository;

    @Autowired
    private CollectionRepository collectionRepository;

    @Autowired
    private InvoiceItemRepository invoiceItemRepository;

    @Autowired
    private OpeningVoucherRepository openingVoucherRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Override
    @Transactional(rollbackFor = Exception.class)
    public CompanyDto createNewTenantSchema(CompanyDto companyDto, String sourceSchema, User user) throws SQLException {
        String schemaName = companyDto.getSchemaName();

        if (!schemaName.matches("^[a-zA-Z0-9_]+$")) {
            throw new BaseException(new ErrorMessage(MessageType.SIRKET_ISIM_HATA));
        }
        if (companyRepository.existsBySchemaName(schemaName))
            throw new BaseException(new ErrorMessage(MessageType.SIRKET_KODU_MEVCUT));

        String finalSource = checkSchemaExists(sourceSchema) ? sourceSchema : "splash";

        //Kopyalanacak Tablolar
        String[] allTables = {"customer", "material",
                "invoice", "invoice_item",
                "material_price_history", "collection", "payroll", "opening_voucher"};

        List<String> tablesWithData = List.of("");
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);

            try (Statement statement = connection.createStatement()) {
                // 1. Şemayı oluştur
                statement.execute("CREATE SCHEMA IF NOT EXISTS " + schemaName);

                // 2. Tabloları oluştur
                for (String tableName : allTables) {
                    statement.execute(String.format(
                            "CREATE TABLE %s.%s (LIKE %s.%s INCLUDING ALL)",
                            schemaName, tableName, finalSource, tableName
                    ));
                    if (tablesWithData.contains(tableName)) {
                        statement.execute(String.format(
                                "INSERT INTO %s.%s SELECT * FROM %s.%s",
                                schemaName, tableName, finalSource, tableName
                        ));
                        updateSequence(statement, schemaName, tableName);
                    }
                }
                connection.commit();

                Company company = new Company();
                company.setName(Objects.requireNonNullElse(companyDto.getName(), "").toUpperCase());
                company.setSchemaName(schemaName);
                company.setInvoiceDescription(Objects.requireNonNullElse(companyDto.getInvoiceDescription(), "").toUpperCase());
                company.setVdNo(Objects.requireNonNullElse(companyDto.getVdNo(), ""));
                company.setCompanyAddress(Objects.requireNonNullElse(companyDto.getCompanyAddress(), "").toUpperCase());
                company.setInvoiceTopMargin(normalizeTopMargin(companyDto.getInvoiceTopMargin()));
                company.setUser(user);
                Company savedCompany = companyRepository.save(company);

                Year year = new Year();
                year.setCompany(savedCompany);
                year.setYearValue(LocalDate.now().getYear());

                Year savedYear = yearRepository.save(year);

                savedCompany.setYears(new ArrayList<>(List.of(savedYear)));

                return convertToDto(savedCompany);
            } catch (SQLException e) {
                connection.rollback();
                throw e;
            }
        }
    }

    @Transactional
    @Override
    public CompanyDto editCompany(CompanyDto companyDto) {
        Company company = companyRepository.findBySchemaName(companyDto.getSchemaName());

        company.setName(Objects.requireNonNullElse(companyDto.getName(), "").toUpperCase());
        company.setInvoiceDescription(Objects.requireNonNullElse(companyDto.getInvoiceDescription(), "").toUpperCase());
        company.setCompanyAddress(Objects.requireNonNullElse(companyDto.getCompanyAddress(), "").toUpperCase());
        company.setVdNo(Objects.requireNonNullElse(companyDto.getVdNo(), ""));
        // Alanı göndermeyen eski istemciler kayıtlı değeri sıfırlamasın
        if (companyDto.getInvoiceTopMargin() != null) {
            company.setInvoiceTopMargin(normalizeTopMargin(companyDto.getInvoiceTopMargin()));
        }
        Company savedCompany = companyRepository.save(company);
        return convertToDto(savedCompany);
    }

    @Override
    public List<CompanyDto> getAllCompanies(User user) {
        List<Company> allCompanies = companyRepository.findAllByUserId(user.getId());
        return allCompanies.stream().map(this::convertToDto)
                .collect(Collectors.toList());
    }

    @Override
    public List<YearDto> getYearsByCompany(Long companyId) {
        List<Year> years = yearRepository.findByCompanyIdOrderByYearValueDesc(companyId);

        return years.stream().map(year -> {
            YearDto yearDto = new YearDto();
            yearDto.setId(year.getId());
            yearDto.setYearValue(year.getYearValue());
            yearDto.setCompanyId(year.getCompany().getId());
            return yearDto;
        }).collect(Collectors.toList());
    }

    @Transactional
    @Override
    public YearDto addYearToCompany(Long companyId, Integer year) {
        if (yearRepository.existsByYearValueAndCompanyId(year, companyId)) {
            throw new BaseException(new ErrorMessage(MessageType.MALI_YIL_MEVCUT));
        }
        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new BaseException(new ErrorMessage(MessageType.SIRKET_BULUNAMADI)));

        Year newYear = new Year();
        newYear.setCompany(company);
        newYear.setYearValue(year);
        Year savedYear = yearRepository.save(newYear);

        YearDto yearDto = new YearDto();
        yearDto.setId(savedYear.getId());
        yearDto.setYearValue(savedYear.getYearValue());
        yearDto.setCompanyId(savedYear.getCompany().getId());
        return yearDto;
    }

    @Transactional
    @Override
    public void deleteCompanyAndYear(Long companyId, Integer year) {
        LocalDate start = LocalDate.of(year, 1, 1);
        LocalDate end = LocalDate.of(year, 12, 31);

        invoiceItemRepository.deleteByCompanyIdAndDateBetween(companyId, start, end);
        invoiceRepository.deleteByCompanyIdAndDateBetween(companyId, start, end);
        payrollRepository.deleteByCompanyIdAndTransactionDateBetween(companyId, start, end);
        collectionRepository.deleteByCompanyIdAndDateBetween(companyId, start, end);
        openingVoucherRepository.deleteByCompanyIdAndDateBetween(companyId, start, end);

        yearRepository.deleteYearValueByCompanyId(year, companyId);
    }

    @EventListener(ApplicationReadyEvent.class)
    @Order(0)
    @Transactional
    protected void createDefaultCompany() throws SQLException {
        String defaultSchema = "splash";

        try {
            Integer schemaCount = jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM information_schema.schemata WHERE schema_name = ?",
                    Integer.class, defaultSchema);

            if (schemaCount == null || schemaCount == 0) {
                try (Connection connection = dataSource.getConnection()) {
                    connection.setAutoCommit(true);

                    try (Statement stmt = connection.createStatement()) {
                        stmt.execute("CREATE SCHEMA IF NOT EXISTS " + defaultSchema);
                        stmt.execute("SET search_path TO " + defaultSchema);

                        ClassPathResource resource = new ClassPathResource("init.sql");
                        ScriptUtils.executeSqlScript(connection, resource);

//                        stmt.execute(String.format(
//                                "INSERT INTO %s.company (name, schema_name, description) VALUES ('Ana Şirket', 'splash', 'Varsayılan')",
//                                defaultSchema));
//
//                        System.out.println(">>> Varsayılan şema (splash) ve tablolar kuruldu.");
                    }
                }
            }
        } catch (Exception e) {
            System.err.println("Sema Kurulum Hatasi: " + e.getMessage());
            // Uygulamanın kurları çekmeye çalışıp patlamasını engellemek için burada durdurabilirsin
        }
    }

    @EventListener(ApplicationReadyEvent.class)
    @Order(1)
    public void setDynamicSearchPath() {
        try {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM information_schema.schemata WHERE schema_name = 'splash'",
                    Integer.class);

            if (count != null && count > 0) {
                jdbcTemplate.execute("SET search_path TO splash, public");
                System.out.println(">>> Arama yolu 'splash' olarak ayarlandı.");
            } else {
                // Yoksa sadece public
                jdbcTemplate.execute("SET search_path TO public");
                System.out.println(">>> splash bulunamadı, varsayılan 'public' kullanılıyor.");
            }
        } catch (Exception e) {
            // Hata durumunda güvenli liman: public
            jdbcTemplate.execute("SET search_path TO public");
        }
    }

    @Override
    public String createDefaultSchemaName() {
        String lastSchema = companyRepository.findMaxSchemaName();

        if (lastSchema == null || lastSchema.isBlank()) {
            return "splash_1";
        }

        try {
            String numberPart = lastSchema.substring(lastSchema.lastIndexOf("_") + 1);
            int nextNumber = Integer.parseInt(numberPart) + 1;
            return "splash_" + nextNumber;
        } catch (Exception e) {
            return "splash_1";
        }
    }

    // Üst boşluk 0-15 cm aralığında tutulur, boş değer 0 sayılır
    private BigDecimal normalizeTopMargin(BigDecimal value) {
        if (value == null) return BigDecimal.ZERO;
        return value.max(BigDecimal.ZERO).min(MAX_INVOICE_TOP_MARGIN);
    }

    private CompanyDto convertToDto(Company company) {
        CompanyDto companyDto = new CompanyDto();
        companyDto.setId(company.getId());
        companyDto.setName(company.getName());
        companyDto.setInvoiceDescription(company.getInvoiceDescription());
        companyDto.setInvoiceTopMargin(normalizeTopMargin(company.getInvoiceTopMargin()));
        companyDto.setSchemaName(company.getSchemaName());
        companyDto.setCompanyAddress(company.getCompanyAddress());
        companyDto.setVdNo(company.getVdNo());
        companyDto.setUserId(company.getUser().getId());
        List<YearDto> yearDtoList = company.getYears().stream()
                .map(year -> {
                    YearDto yearDto = new YearDto();
                    yearDto.setId(year.getId());
                    yearDto.setYearValue(year.getYearValue());
                    yearDto.setCompanyId(year.getCompany().getId());
                    return yearDto;
                }).collect(Collectors.toList());

        companyDto.setYears(yearDtoList);
        return companyDto;
    }

    private void updateSequence(Statement statement, String schemaName, String tableName) throws SQLException {
        String sql = String.format(
                "SELECT setval(pg_get_serial_sequence('%s.%s', 'id'), coalesce(max(id), 1)) FROM %s.%s",
                schemaName, tableName, schemaName, tableName
        );
        statement.execute(sql);
    }

    private boolean checkSchemaExists(String schemaName) throws SQLException {
        try (Connection conn = dataSource.getConnection()) {
            var rs = conn.getMetaData().getSchemas(null, schemaName);
            return rs.next();
        }
    }

}

