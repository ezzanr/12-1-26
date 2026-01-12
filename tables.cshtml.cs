using Inventory_Management.Data;
using Inventory_Management.Helpers;
using Inventory_Management.Models;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;
using OfficeOpenXml;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Tasks;

namespace Inventory_Management.Pages
{
    public class tablesModel : PageModel
    {
        private readonly ApplicationDbContext _context;
        private readonly string _lastUpdateFilePath;
        private static readonly HashSet<string> TagPlaceholders = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "", "n/a", "na", "no asset tag", "none", "-", "not available"
        };

        public tablesModel(ApplicationDbContext context, IWebHostEnvironment env)
        {
            _context = context;
            _lastUpdateFilePath = Path.Combine(env.ContentRootPath, "App_Data", "last_update.txt");
            var dir = Path.GetDirectoryName(_lastUpdateFilePath);
            if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
        }

        public DateTime? LastUpdated { get; set; }

        public async Task<IActionResult> OnGetAsync()
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return RedirectToPage("/SignIn");
            }

            LastUpdated = ReadLastUpdated();
            return Page();
        }

        // ============================================================================
        // GET: Fetch Assets with User and Status (AJAX) - OPTIMIZED
        // ============================================================================

        public async Task<IActionResult> OnGetGetAssetsAsync()
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return new JsonResult(new { success = false, message = "Not authenticated" });
            }

            try
            {
                Console.WriteLine("[GetAssets] Starting to fetch assets...");
                var startTime = DateTime.Now;

                var assets = await _context.Assets
                    .OrderBy(a => a.AssetID)
                    .Select(a => new
                    {
                        a.AssetID,
                        a.AssetName,
                        a.FortiEDR,
                        a.OSType,
                        a.Domain,
                        a.OS,
                        a.Model,
                        a.Manufacturer,
                        a.Type,
                        a.IPAddress,
                        a.Area,
                        a.MACAddress,
                        PurchaseDate = a.PurchaseDate.HasValue
                            ? a.PurchaseDate.Value.ToString("yyyy-MM-dd")
                            : "",
                        WarrantyDate = a.WarrantyDate.HasValue
                            ? a.WarrantyDate.Value.ToString("yyyy-MM-dd")
                            : "",
                        a.Age,
                        a.SerialNumber,
                        a.AssetTag,
                        a.Remarks,
                        a.Location,
                        User = _context.Assignments
                            .Where(asgn => asgn.AssetID == a.AssetID)
                            .OrderByDescending(asgn => asgn.LastUpdated)
                            .Select(asgn => _context.Employees
                                .Where(e => e.EmployeeID == asgn.EmployeeID)
                                .Select(e => e.EmployeeName)
                                .FirstOrDefault())
                            .FirstOrDefault() ?? "",
                        Status = _context.Assignments
                            .Where(asgn => asgn.AssetID == a.AssetID)
                            .OrderByDescending(asgn => asgn.LastUpdated)
                            .Select(asgn => asgn.Status)
                            .FirstOrDefault() ?? ""
                    })
                    .AsNoTracking()
                    .ToListAsync();

                var elapsed = (DateTime.Now - startTime).TotalMilliseconds;
                Console.WriteLine($"[GetAssets] Fetched {assets.Count} assets in {elapsed}ms");

                return new JsonResult(assets);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[GetAssets] Error: {ex.Message}");
                return new JsonResult(new { success = false, message = "Error loading data" });
            }
        }

        // ============================================================================
        // POST: Save Multiple Assets (Bulk Save with User and Status) - FIXED
        // ============================================================================

        [HttpPost]
        public async Task<IActionResult> OnPostSaveAssetsBatchAsync([FromBody] JsonElement rawJson)
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return new JsonResult(new { success = false, message = "Session expired" });
            }

            Console.WriteLine($"[SaveAssets] Received JSON: {rawJson.GetRawText()}");

            List<AssetImportDto> assets;
            try
            {
                var options = new JsonSerializerOptions
                {
                    PropertyNameCaseInsensitive = true,
                    Converters = { new EmptyStringToNullDateTimeConverter() }
                };

                assets = JsonSerializer.Deserialize<List<AssetImportDto>>(rawJson.GetRawText(), options);

                Console.WriteLine($"[SaveAssets] Parsed {assets?.Count ?? 0} assets");

                if (assets != null && assets.Any())
                {
                    var first = assets[0];
                    Console.WriteLine($"[SaveAssets] First asset: AssetName='{first.AssetName}', User='{first.User}', Status='{first.Status}'");
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[SaveAssets] Parse error: {ex.Message}");
                return new JsonResult(new { success = false, message = "Failed to parse data: " + ex.Message });
            }

            if (assets == null || !assets.Any())
            {
                Console.WriteLine("[SaveAssets] ERROR: No assets after parsing");
                return new JsonResult(new { success = false, message = "No data to save" });
            }

            try
            {
                int added = 0;
                int updated = 0;
                var errors = new List<string>();

                int adminId = 1;
                try
                {
                    var adminIdInt = HttpContext.Session.GetInt32("AdminID");
                    if (adminIdInt.HasValue)
                    {
                        adminId = adminIdInt.Value;
                        Console.WriteLine($"[SaveAssets] Using AdminID: {adminId}");
                    }
                    else
                    {
                        Console.WriteLine("[SaveAssets] AdminID not found in session, defaulting to 1");
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[SaveAssets] Error getting AdminID: {ex.Message}");
                    adminId = 1;
                }

                Console.WriteLine($"[SaveAssets] Processing {assets.Count} assets");

                foreach (var dto in assets)
                {
                    var rowIndex = assets.IndexOf(dto) + 1;

                    if (string.IsNullOrWhiteSpace(dto.AssetName))
                    {
                        errors.Add($"Row {rowIndex}: Asset Name required");
                        continue;
                    }

                    var asset = new Asset
                    {
                        AssetID = dto.AssetID,
                        AssetName = dto.AssetName?.Trim(),
                        AssetTag = NormalizeTag(dto.AssetTag),
                        Type = dto.Type?.Trim(),
                        Domain = dto.Domain?.Trim(),
                        OSType = dto.OSType?.Trim(),
                        OS = dto.OS?.Trim(),
                        Model = dto.Model?.Trim(),
                        Manufacturer = dto.Manufacturer?.Trim(),
                        FortiEDR = dto.FortiEDR?.Trim(),
                        IPAddress = dto.IPAddress?.Trim(),
                        MACAddress = dto.MACAddress?.Trim(),
                        SerialNumber = dto.SerialNumber?.Trim(),
                        Area = dto.Area?.Trim(),
                        Location = dto.Location?.Trim(),
                        PurchaseDate = dto.PurchaseDate,
                        WarrantyDate = dto.WarrantyDate,
                        Remarks = dto.Remarks?.Trim(),
                        LastUpdated = DateTime.Now
                    };

                    if (asset.PurchaseDate.HasValue)
                    {
                        var (years, months) = CalculateAge(asset.PurchaseDate.Value);
                        asset.Age = $"{years} yrs {months} months";
                    }

                    if (!string.IsNullOrWhiteSpace(asset.AssetTag))
                    {
                        var duplicate = await _context.Assets
                            .AsNoTracking()
                            .FirstOrDefaultAsync(x => x.AssetTag != null &&
                                x.AssetTag.Trim().ToLower() == asset.AssetTag.Trim().ToLower() &&
                                x.AssetID != asset.AssetID);

                        if (duplicate != null)
                        {
                            errors.Add($"Row {rowIndex}: Asset Tag '{asset.AssetTag}' already exists");
                            continue;
                        }
                    }

                    // Save or update asset
                    if (asset.AssetID == 0)
                    {
                        _context.Assets.Add(asset);
                        await _context.SaveChangesAsync();
                        added++;
                        Console.WriteLine($"[SaveAssets] Added new asset: {asset.AssetName} (ID: {asset.AssetID})");
                    }
                    else
                    {
                        var existing = await _context.Assets.FindAsync(asset.AssetID);
                        if (existing == null)
                        {
                            errors.Add($"Row {rowIndex}: Asset not found");
                            continue;
                        }

                        UpdateAssetProperties(existing, asset);
                        updated++;
                        Console.WriteLine($"[SaveAssets] Updated asset: {asset.AssetName} (ID: {asset.AssetID})");
                    }

                    // ✅ CRITICAL FIX: Handle User and Status assignment updates
                    bool hasUser = !string.IsNullOrWhiteSpace(dto.User);
                    bool hasStatus = !string.IsNullOrWhiteSpace(dto.Status);

                    Console.WriteLine($"[SaveAssets] Asset {asset.AssetID}: User='{dto.User}', Status='{dto.Status}', HasUser={hasUser}, HasStatus={hasStatus}");

                    if (hasUser || hasStatus)
                    {
                        Employee employee = null;

                        // Get or create employee if user is provided
                        if (hasUser)
                        {
                            var userName = dto.User.Trim();
                            employee = await _context.Employees
                                .FirstOrDefaultAsync(e => e.EmployeeName.Trim().ToLower() == userName.ToLower());

                            if (employee == null)
                            {
                                employee = new Employee
                                {
                                    EmployeeName = userName,
                                    LastUpdated = DateTime.Now
                                };
                                _context.Employees.Add(employee);
                                await _context.SaveChangesAsync();
                                Console.WriteLine($"[SaveAssets] Created new employee: {userName} (ID: {employee.EmployeeID})");
                            }
                            else
                            {
                                Console.WriteLine($"[SaveAssets] Found existing employee: {userName} (ID: {employee.EmployeeID})");
                            }
                        }

                        // ✅ KEY FIX: Find assignment by AssetID alone (not by both AssetID and EmployeeID)
                        // This allows updating status even when employee changes
                        var assignment = await _context.Assignments
                            .FirstOrDefaultAsync(a => a.AssetID == asset.AssetID);

                        if (assignment == null)
                        {
                            // Create new assignment only if we have a user
                            if (employee != null)
                            {
                                assignment = new Assignment
                                {
                                    AssetID = asset.AssetID,
                                    EmployeeID = employee.EmployeeID,
                                    AdminID = adminId,
                                    Status = hasStatus ? dto.Status.Trim() : "",
                                    LastUpdated = DateTime.Now
                                };
                                _context.Assignments.Add(assignment);
                                Console.WriteLine($"[SaveAssets] ✅ Created assignment: Asset {asset.AssetID} -> Employee {employee.EmployeeID} with Status '{assignment.Status}'");
                            }
                            else if (hasStatus)
                            {
                                // Edge case: Status without user - log warning
                                Console.WriteLine($"[SaveAssets] ⚠️ Warning: Status '{dto.Status}' provided without User for Asset {asset.AssetID} - cannot create assignment");
                            }
                        }
                        else
                        {
                            // Update existing assignment
                            bool assignmentChanged = false;

                            // Update employee if provided and different
                            if (employee != null && assignment.EmployeeID != employee.EmployeeID)
                            {
                                assignment.EmployeeID = employee.EmployeeID;
                                assignmentChanged = true;
                                Console.WriteLine($"[SaveAssets] ✅ Updated assignment employee: Asset {asset.AssetID} -> Employee {employee.EmployeeID}");
                            }

                            // Update status if provided
                            if (hasStatus)
                            {
                                var newStatus = dto.Status.Trim();
                                if (assignment.Status != newStatus)
                                {
                                    assignment.Status = newStatus;
                                    assignmentChanged = true;
                                    Console.WriteLine($"[SaveAssets] ✅ Updated assignment status: Asset {asset.AssetID} -> Status '{newStatus}'");
                                }
                            }

                            if (assignmentChanged)
                            {
                                assignment.AdminID = adminId;
                                assignment.LastUpdated = DateTime.Now;
                            }
                            else
                            {
                                Console.WriteLine($"[SaveAssets] No changes to assignment for Asset {asset.AssetID}");
                            }
                        }
                    }
                    else
                    {
                        // No user and no status - check if we should remove assignment
                        var existingAssignment = await _context.Assignments
                            .FirstOrDefaultAsync(a => a.AssetID == asset.AssetID);

                        if (existingAssignment != null)
                        {
                            Console.WriteLine($"[SaveAssets] Asset {asset.AssetID} has no user/status but assignment exists - keeping assignment");
                            // We keep the assignment as is - don't delete unless explicitly requested
                        }
                    }
                }

                if (errors.Any())
                {
                    return new JsonResult(new
                    {
                        success = false,
                        message = "Validation errors",
                        errors
                    });
                }

                await _context.SaveChangesAsync();
                UpdateLastUpdated(DateTime.UtcNow);

                Console.WriteLine($"[SaveAssets] ✅ SUCCESS: {added} added, {updated} updated");

                return new JsonResult(new
                {
                    success = true,
                    message = $"Saved: {added} added, {updated} updated"
                });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[SaveAssets] ❌ ERROR: {ex.Message}");
                Console.WriteLine($"[SaveAssets] Stack trace: {ex.StackTrace}");
                return new JsonResult(new
                {
                    success = false,
                    message = "Error saving data: " + ex.Message
                });
            }
        }

        // ============================================================================
        // POST: Delete Single Asset (AJAX)
        // ============================================================================

        [HttpPost]
        public async Task<IActionResult> OnPostDeleteAssetAsync(int id)
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return new JsonResult(new { success = false, message = "Session expired" });
            }

            try
            {
                Console.WriteLine($"[DeleteAsset] Deleting asset ID: {id}");

                var asset = await _context.Assets
                    .Include(a => a.Assignments)
                    .FirstOrDefaultAsync(a => a.AssetID == id);

                if (asset == null)
                {
                    Console.WriteLine($"[DeleteAsset] Asset not found: {id}");
                    return new JsonResult(new { success = false, message = "Asset not found" });
                }

                if (asset.Assignments != null && asset.Assignments.Any())
                {
                    Console.WriteLine($"[DeleteAsset] Asset has {asset.Assignments.Count} assignments, deleting them first");
                    _context.Assignments.RemoveRange(asset.Assignments);
                }

                _context.Assets.Remove(asset);
                await _context.SaveChangesAsync();

                UpdateLastUpdated(DateTime.UtcNow);

                Console.WriteLine($"[DeleteAsset] Successfully deleted asset: {asset.AssetName}");
                return new JsonResult(new
                {
                    success = true,
                    message = $"Asset '{asset.AssetName}' deleted successfully"
                });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[DeleteAsset] Error: {ex.Message}");
                return new JsonResult(new { success = false, message = "Error deleting asset: " + ex.Message });
            }
        }

        // ============================================================================
        // POST: Delete All Assets (AJAX)
        // ============================================================================

        [HttpPost]
        public async Task<IActionResult> OnPostDeleteAllAssetsAsync([FromBody] List<int> assetIDs)
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return new JsonResult(new { success = false, message = "Session expired" });
            }

            if (assetIDs == null || !assetIDs.Any())
            {
                return new JsonResult(new { success = true, message = "No assets to delete" });
            }

            try
            {
                Console.WriteLine($"[DeleteAllAssets] Deleting {assetIDs.Count} assets");

                var assets = await _context.Assets
                    .Include(a => a.Assignments)
                    .Where(a => assetIDs.Contains(a.AssetID))
                    .ToListAsync();

                Console.WriteLine($"[DeleteAllAssets] Found {assets.Count} assets in database");

                foreach (var asset in assets)
                {
                    if (asset.Assignments != null && asset.Assignments.Any())
                    {
                        _context.Assignments.RemoveRange(asset.Assignments);
                    }
                }

                _context.Assets.RemoveRange(assets);
                await _context.SaveChangesAsync();

                UpdateLastUpdated(DateTime.UtcNow);

                Console.WriteLine($"[DeleteAllAssets] Successfully deleted {assets.Count} assets");
                return new JsonResult(new
                {
                    success = true,
                    message = $"Successfully deleted {assets.Count} asset(s)"
                });
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[DeleteAllAssets] Error: {ex.Message}");
                return new JsonResult(new { success = false, message = "Error deleting assets: " + ex.Message });
            }
        }

        // ============================================================================
        // GET: Export to Excel
        // ============================================================================

        public async Task<IActionResult> OnGetExportGridToExcelAsync(string gridType)
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return RedirectToPage("/SignIn");
            }

            try
            {
                using var package = new ExcelPackage();
                var assets = await _context.Assets.OrderBy(a => a.AssetID).ToListAsync();
                var worksheet = package.Workbook.Worksheets.Add("Assets");

                var headers = new[]
                {
                    "Asset Name", "FortiEDR", "OS Type", "Domain", "User", "OS", "Model",
                    "Manufacturer", "Type", "IP Address", "Area", "Status", "MAC Address",
                    "Purchase Date", "Warranty Date", "Age", "Serial Number", "Asset Tag",
                    "Remarks", "Location"
                };

                for (int i = 0; i < headers.Length; i++)
                {
                    worksheet.Cells[1, i + 1].Value = headers[i];
                    worksheet.Cells[1, i + 1].Style.Font.Bold = true;
                }

                int row = 2;
                foreach (var asset in assets)
                {
                    var assignment = await _context.Assignments
                        .Where(a => a.AssetID == asset.AssetID)
                        .OrderByDescending(a => a.LastUpdated)
                        .FirstOrDefaultAsync();

                    string userName = "";
                    string status = "";

                    if (assignment != null)
                    {
                        var employee = await _context.Employees
                            .FirstOrDefaultAsync(e => e.EmployeeID == assignment.EmployeeID);
                        userName = employee?.EmployeeName ?? "";
                        status = assignment.Status ?? "";
                    }

                    worksheet.Cells[row, 1].Value = asset.AssetName;
                    worksheet.Cells[row, 2].Value = asset.FortiEDR;
                    worksheet.Cells[row, 3].Value = asset.OSType;
                    worksheet.Cells[row, 4].Value = asset.Domain;
                    worksheet.Cells[row, 5].Value = userName;
                    worksheet.Cells[row, 6].Value = asset.OS;
                    worksheet.Cells[row, 7].Value = asset.Model;
                    worksheet.Cells[row, 8].Value = asset.Manufacturer;
                    worksheet.Cells[row, 9].Value = asset.Type;
                    worksheet.Cells[row, 10].Value = asset.IPAddress;
                    worksheet.Cells[row, 11].Value = asset.Area;
                    worksheet.Cells[row, 12].Value = status;
                    worksheet.Cells[row, 13].Value = asset.MACAddress;
                    worksheet.Cells[row, 14].Value = asset.PurchaseDate?.ToString("yyyy-MM-dd");
                    worksheet.Cells[row, 15].Value = asset.WarrantyDate?.ToString("yyyy-MM-dd");
                    worksheet.Cells[row, 16].Value = asset.Age;
                    worksheet.Cells[row, 17].Value = asset.SerialNumber;
                    worksheet.Cells[row, 18].Value = asset.AssetTag;
                    worksheet.Cells[row, 19].Value = asset.Remarks;
                    worksheet.Cells[row, 20].Value = asset.Location;
                    row++;
                }

                worksheet.Cells[worksheet.Dimension.Address].AutoFitColumns();

                var stream = new MemoryStream();
                package.SaveAs(stream);
                stream.Position = 0;

                var fileName = $"assets_{DateTime.Now:yyyyMMdd_HHmmss}.xlsx";

                return base.File(
                    stream.ToArray(),
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    fileName
                );
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Export error: {ex.Message}");
                TempData["ErrorMessage"] = "Error exporting to Excel";
                return RedirectToPage();
            }
        }

        // ============================================================================
        // Helper Methods
        // ============================================================================

        private string NormalizeTag(string tag)
        {
            if (string.IsNullOrWhiteSpace(tag)) return null;
            tag = tag.Trim();
            if (TagPlaceholders.Contains(tag)) return null;
            return tag;
        }

        private void UpdateAssetProperties(Asset existing, Asset updated)
        {
            existing.AssetName = updated.AssetName;
            existing.AssetTag = updated.AssetTag;
            existing.Type = updated.Type;
            existing.Domain = updated.Domain;
            existing.OSType = updated.OSType;
            existing.OS = updated.OS;
            existing.Model = updated.Model;
            existing.Manufacturer = updated.Manufacturer;
            existing.FortiEDR = updated.FortiEDR;
            existing.IPAddress = updated.IPAddress;
            existing.MACAddress = updated.MACAddress;
            existing.SerialNumber = updated.SerialNumber;
            existing.Area = updated.Area;
            existing.Location = updated.Location;
            existing.PurchaseDate = updated.PurchaseDate;
            existing.WarrantyDate = updated.WarrantyDate;
            existing.Age = updated.Age;
            existing.Remarks = updated.Remarks;
            existing.LastUpdated = DateTime.Now;
        }

        private (int years, int months) CalculateAge(DateTime purchaseDate)
        {
            var now = DateTime.Now;
            int years = now.Year - purchaseDate.Year;
            int months = now.Month - purchaseDate.Month;

            if (months < 0)
            {
                years--;
                months += 12;
            }

            if (now.Day < purchaseDate.Day)
            {
                months--;
                if (months < 0)
                {
                    years--;
                    months += 12;
                }
            }

            return (years, months);
        }

        private void UpdateLastUpdated(DateTime dt)
        {
            try
            {
                var myt = TimeZoneInfo.ConvertTimeFromUtc(dt,
                    TimeZoneInfo.FindSystemTimeZoneById("Singapore Standard Time"));
                System.IO.File.WriteAllText(_lastUpdateFilePath, myt.ToString("o"));
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Failed to update timestamp: {ex.Message}");
            }
        }

        private DateTime? ReadLastUpdated()
        {
            try
            {
                if (!System.IO.File.Exists(_lastUpdateFilePath)) return null;
                var text = System.IO.File.ReadAllText(_lastUpdateFilePath).Trim();
                if (DateTime.TryParse(text, out var dt)) return dt;
                return null;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error reading last updated: {ex.Message}");
                return null;
            }
        }

        // ============================================================================
        // GET: Get Last Updated Time (AJAX)
        // ============================================================================

        public async Task<IActionResult> OnGetGetLastUpdatedAsync()
        {
            if (!SessionHelper.IsAuthenticated(HttpContext))
            {
                return new JsonResult(new { success = false, message = "Not authenticated" });
            }

            try
            {
                var lastUpdated = ReadLastUpdated();

                if (lastUpdated.HasValue)
                {
                    // Convert to Malaysia Time (MYT)
                    var malaysiaTimeZone = TimeZoneInfo.FindSystemTimeZoneById("Singapore Standard Time"); // Singapore timezone is same as Malaysia timezone
                    var malaysiaTime = TimeZoneInfo.ConvertTimeFromUtc(lastUpdated.Value.ToUniversalTime(), malaysiaTimeZone);

                    return new JsonResult(new
                    {
                        success = true,
                        lastUpdated = malaysiaTime.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                        displayTime = malaysiaTime.ToString("dd MMM yyyy HH:mm")
                    });
                }
                else
                {
                    return new JsonResult(new
                    {
                        success = true,
                        lastUpdated = "",
                        displayTime = "No updates yet"
                    });
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[GetLastUpdated] Error: {ex.Message}");
                return new JsonResult(new { success = false, message = "Error loading last update time" });
            }
        }
    }

    public class AssetImportDto
    {
        [JsonPropertyName("assetID")]
        public int AssetID { get; set; }

        [JsonPropertyName("assetName")]
        public string AssetName { get; set; }

        [JsonPropertyName("fortiEDR")]
        public string FortiEDR { get; set; }

        [JsonPropertyName("osType")]
        public string OSType { get; set; }

        [JsonPropertyName("domain")]
        public string Domain { get; set; }

        [JsonPropertyName("user")]
        public string User { get; set; }

        [JsonPropertyName("os")]
        public string OS { get; set; }

        [JsonPropertyName("model")]
        public string Model { get; set; }

        [JsonPropertyName("manufacturer")]
        public string Manufacturer { get; set; }

        [JsonPropertyName("type")]
        public string Type { get; set; }

        [JsonPropertyName("ipAddress")]
        public string IPAddress { get; set; }

        [JsonPropertyName("area")]
        public string Area { get; set; }

        [JsonPropertyName("status")]
        public string Status { get; set; }

        [JsonPropertyName("macAddress")]
        public string MACAddress { get; set; }

        [JsonPropertyName("purchaseDate")]
        public DateTime? PurchaseDate { get; set; }

        [JsonPropertyName("warrantyDate")]
        public DateTime? WarrantyDate { get; set; }

        [JsonPropertyName("serialNumber")]
        public string SerialNumber { get; set; }

        [JsonPropertyName("assetTag")]
        public string AssetTag { get; set; }

        [JsonPropertyName("remarks")]
        public string Remarks { get; set; }

        [JsonPropertyName("location")]
        public string Location { get; set; }
    }

    public class EmptyStringToNullDateTimeConverter : JsonConverter<DateTime?>
    {
        public override DateTime? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            if (reader.TokenType == JsonTokenType.String)
            {
                var stringValue = reader.GetString();
                if (string.IsNullOrWhiteSpace(stringValue))
                {
                    return null;
                }

                if (DateTime.TryParse(stringValue, out var date))
                {
                    return date;
                }

                return null;
            }

            if (reader.TokenType == JsonTokenType.Null)
            {
                return null;
            }

            throw new JsonException($"Cannot convert {reader.TokenType} to DateTime?");
        }

        public override void Write(Utf8JsonWriter writer, DateTime? value, JsonSerializerOptions options)
        {
            if (value.HasValue)
            {
                writer.WriteStringValue(value.Value.ToString("yyyy-MM-dd"));
            }
            else
            {
                writer.WriteNullValue();
            }
        }
    }
}