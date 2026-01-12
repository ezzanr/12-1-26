// ============================================================================
// AG-Grid Spreadsheet for IT Assets Management - COMPLETE FIXED VERSION
// ============================================================================

// IMPORTANT: This order MUST match the backend export order exactly
const COLUMNS = [
    {
        field: 'rowNum',
        headerName: '#',
        editable: false,
        pinned: 'left',
        width: 70,
        cellStyle: { fontWeight: 'bold', color: '#64748b', textAlign: 'center' },
        valueGetter: params => params.node.rowIndex + 1
    },
    { field: 'assetName', headerName: 'Asset Name', editable: true, pinned: 'left', width: 200, cellClass: 'required-cell' },
    { field: 'fortiEDR', headerName: 'FortiEDR', editable: true, width: 130 },
    { field: 'osType', headerName: 'OS Type', editable: true, width: 120 },
    { field: 'domain', headerName: 'Domain', editable: true, width: 140 },
    { field: 'user', headerName: 'User', editable: true, width: 140 },
    { field: 'os', headerName: 'OS', editable: true, width: 140 },
    { field: 'model', headerName: 'Model', editable: true, width: 140 },
    { field: 'manufacturer', headerName: 'Manufacturer', editable: true, width: 150 },
    { field: 'type', headerName: 'Type', editable: true, width: 120 },
    { field: 'ipAddress', headerName: 'IP Address', editable: true, width: 130 },
    { field: 'area', headerName: 'Area', editable: true, width: 120 },
    {
        field: 'status',
        headerName: 'Status',
        editable: true,
        width: 130,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: {
            values: ['Active', 'Inactive', 'Retired', 'Under Repair']
        },
        cellRenderer: params => {
            if (!params.value) return '';
            const status = params.value.toLowerCase();
            let className = 'status-badge ';
            if (status === 'active') className += 'status-active';
            else if (status === 'inactive') className += 'status-inactive';
            else if (status === 'retired') className += 'status-retired';
            else if (status.includes('repair')) className += 'status-underrepair';
            return `<span class="${className}">${params.value}</span>`;
        }
    },
    { field: 'macAddress', headerName: 'MAC Address', editable: true, width: 150 },
    { field: 'purchaseDate', headerName: 'Purchase Date', editable: true, width: 140 },
    { field: 'warrantyDate', headerName: 'Warranty Date', editable: true, width: 140 },
    {
        field: 'age',
        headerName: 'Age',
        editable: false,
        width: 140,
        cellRenderer: params => {
            if (!params.value) return '';
            const match = params.value.match(/(\d+)\s*yrs?/i);
            const years = match ? parseInt(match[1]) : 0;
            let className = 'age-badge ';
            if (years >= 6) className += 'age-red';
            else className += 'age-green';
            return `<span class="${className}">${params.value}</span>`;
        }
    },
    { field: 'serialNumber', headerName: 'Serial Number', editable: true, width: 150 },
    { field: 'assetTag', headerName: 'Asset Tag', editable: true, width: 130 },
    { field: 'remarks', headerName: 'Remarks', editable: true, width: 200 },
    { field: 'location', headerName: 'Location', editable: true, width: 140 },
    {
        headerName: 'Actions',
        pinned: 'right',
        width: 110,
        cellRenderer: params => {
            return `
                <div class="action-btns">
                    <button class="btn-icon duplicate" title="Duplicate Row">
                        <i class="fas fa-copy"></i>
                    </button>
                    <button class="btn-icon delete" title="Delete Row">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            `;
        }
    }
];

let gridApi;
let gridColumnApi;
let currentStatusFilter = 'all';
let currentAgeFilter = 'all';
let columnCheckboxes = new Map(); // Store checkbox elements for easy access

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
    initializeGrid();
    bindEventListeners();
    initializeColumnPicker();
    loadData();
});

function initializeGrid() {
    const gridOptions = {
        columnDefs: COLUMNS,
        defaultColDef: {
            sortable: true,
            filter: true,
            resizable: true,
            suppressMenu: true
        },
        enableRangeSelection: true,
        enableFillHandle: true,
        suppressRowClickSelection: true,
        rowSelection: 'multiple',
        animateRows: true,
        undoRedoCellEditing: true,
        undoRedoCellEditingLimit: 50,
        enableCellChangeFlash: true,
        singleClickEdit: true,
        stopEditingWhenCellsLoseFocus: true,
        onCellClicked: handleCellClick,
        onCellValueChanged: handleCellValueChanged,
        onPasteEnd: () => updateRowCount(),
        processCellForClipboard: params => params.value ?? '',
        processCellFromClipboard: params => params.value,
        onGridReady: (params) => {
            console.log('Grid initialized and ready');
            hideGrid();
        },
        onFirstDataRendered: (params) => {
            console.log('First data rendered in grid');
            const rowCount = gridApi.getDisplayedRowCount();
            if (rowCount > 0) {
                showGrid();
            }
        },
        isExternalFilterPresent: isExternalFilterPresent,
        doesExternalFilterPass: doesExternalFilterPass
    };

    const gridDiv = document.getElementById('assetsGrid');
    if (!gridDiv) {
        console.error('Grid container not found!');
        return;
    }

    console.log('Creating AG Grid instance');
    gridApi = agGrid.createGrid(gridDiv, gridOptions);
    gridColumnApi = gridApi.columnApi || gridApi;
}

function isExternalFilterPresent() {
    return currentStatusFilter !== 'all' || currentAgeFilter !== 'all';
}

function doesExternalFilterPass(node) {
    const data = node.data;

    // Status filter
    if (currentStatusFilter !== 'all') {
        const status = (data.status || '').toLowerCase().trim();
        if (currentStatusFilter === 'active' && status !== 'active') return false;
        if (currentStatusFilter === 'inactive' && status !== 'inactive') return false;
    }

    // Age filter
    if (currentAgeFilter !== 'all') {
        const ageStr = data.age || '';
        const match = ageStr.match(/(\d+)\s*yrs?/i);
        const years = match ? parseInt(match[1]) : 0;

        if (currentAgeFilter === 'above6' && years < 6) return false;
        if (currentAgeFilter === 'below6' && years >= 6) return false;
    }

    return true;
}

function bindEventListeners() {
    document.getElementById('addRowBtn')?.addEventListener('click', addRow);
    document.getElementById('emptyAddBtn')?.addEventListener('click', addRow);
    document.getElementById('saveBtn')?.addEventListener('click', saveChanges);
    document.getElementById('exportBtn')?.addEventListener('click', exportToExcel);
    document.getElementById('pasteBtn')?.addEventListener('click', showPasteDialog);
    document.getElementById('deleteAllBtn')?.addEventListener('click', deleteAll);
    document.getElementById('searchInput')?.addEventListener('input', handleSearch);
    document.getElementById('columnsBtn')?.addEventListener('click', toggleColumnsDropdown);
    document.getElementById('selectAllBtn')?.addEventListener('click', () => toggleAllColumns(true));
    document.getElementById('deselectAllBtn')?.addEventListener('click', () => toggleAllColumns(false));
    document.getElementById('columnSearch')?.addEventListener('input', filterColumnSearch);

    // Status filter options
    document.querySelectorAll('#statusFilterDropdown .filter-option').forEach(option => {
        option.addEventListener('click', function () {
            const filterValue = this.getAttribute('data-filter');
            console.log('Status filter clicked:', filterValue);
            applyStatusFilter(filterValue);

            // Update active state
            this.closest('.filter-dropdown-content').querySelectorAll('.filter-option').forEach(opt => {
                opt.classList.remove('active');
            });
            this.classList.add('active');

            // Close dropdown
            this.closest('.filter-dropdown-content').classList.remove('show');
        });
    });

    // Age filter options
    document.querySelectorAll('#ageFilterDropdown .filter-option').forEach(option => {
        option.addEventListener('click', function () {
            const filterValue = this.getAttribute('data-filter');
            console.log('Age filter clicked:', filterValue);
            applyAgeFilter(filterValue);

            // Update active state
            this.closest('.filter-dropdown-content').querySelectorAll('.filter-option').forEach(opt => {
                opt.classList.remove('active');
            });
            this.classList.add('active');

            // Close dropdown
            this.closest('.filter-dropdown-content').classList.remove('show');
        });
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', function (e) {
        const columnsBtn = document.getElementById('columnsBtn');
        const columnsDropdown = document.getElementById('columnsDropdown');
        const statusBtn = document.getElementById('statusFilterBtn');
        const statusDropdown = document.getElementById('statusFilterDropdown');
        const ageBtn = document.getElementById('ageFilterBtn');
        const ageDropdown = document.getElementById('ageFilterDropdown');

        // Close columns dropdown
        if (columnsBtn && columnsDropdown && !columnsBtn.contains(e.target) && !columnsDropdown.contains(e.target)) {
            columnsDropdown.classList.remove('show');
        }

        // Close status filter
        if (statusBtn && statusDropdown && !statusBtn.contains(e.target) && !statusDropdown.contains(e.target)) {
            statusDropdown.classList.remove('show');
        }

        // Close age filter
        if (ageBtn && ageDropdown && !ageBtn.contains(e.target) && !ageDropdown.contains(e.target)) {
            ageDropdown.classList.remove('show');
        }
    });

    document.addEventListener('paste', e => {
        if (!['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            if (text) handlePasteData(text);
        }
    });
}

// ============================================================================
// FILTER FUNCTIONS - FIXED VERSION
// ============================================================================

function applyStatusFilter(filterValue) {
    console.log('Applying status filter:', filterValue);
    currentStatusFilter = filterValue;
    if (gridApi) {
        console.log('Calling onFilterChanged()');
        gridApi.onFilterChanged();
        updateRowCount();
        showToast('Info', `Showing ${filterValue === 'all' ? 'all statuses' : filterValue}`, 'info');
    }
}

function applyAgeFilter(filterValue) {
    console.log('Applying age filter:', filterValue);
    currentAgeFilter = filterValue;
    if (gridApi) {
        console.log('Calling onFilterChanged()');
        gridApi.onFilterChanged();
        updateRowCount();
        showToast('Info', `Showing assets ${filterValue === 'all' ? 'all ages' : filterValue === 'above6' ? 'above 6 years' : 'below 6 years'}`, 'info');
    }
}

// ============================================================================
// COLUMN PICKER - COMPLETELY FIXED VERSION
// ============================================================================

function initializeColumnPicker() {
    const columnsList = document.getElementById('columnsList');
    if (!columnsList) {
        console.error('Columns list element not found');
        return;
    }

    // Clear and populate the columns list
    columnsList.innerHTML = '';
    columnCheckboxes.clear();

    // Define toggleable columns (exclude rowNum and Actions)
    const toggleableColumns = COLUMNS.filter(col =>
        col.field &&
        col.field !== 'rowNum' &&
        col.headerName !== 'Actions'
    );

    console.log('Initializing column picker with', toggleableColumns.length, 'columns');

    toggleableColumns.forEach(col => {
        const div = document.createElement('div');
        div.className = 'column-item';

        const checkboxId = `col-checkbox-${col.field}`;
        div.innerHTML = `
            <label for="${checkboxId}">
                <input type="checkbox" id="${checkboxId}" data-field="${col.field}" checked>
                <span>${col.headerName}</span>
            </label>
        `;

        columnsList.appendChild(div);

        // Get the checkbox and store it
        const checkbox = div.querySelector('input[type="checkbox"]');
        columnCheckboxes.set(col.field, checkbox);

        // Add change event listener
        checkbox.addEventListener('change', function () {
            console.log(`Column checkbox changed: ${col.field} = ${this.checked}`);
            toggleColumnVisibility(col.field, this.checked);
        });

        // Set initial state based on grid
        setTimeout(() => {
            if (gridColumnApi) {
                const column = gridColumnApi.getColumn(col.field);
                if (column) {
                    const isVisible = gridColumnApi.getColumn(col.field).isVisible();
                    checkbox.checked = isVisible;
                    console.log(`Column ${col.field} initial visibility: ${isVisible}`);
                }
            }
        }, 100);
    });

    console.log('Column picker initialized');
}

function toggleColumnVisibility(field, visible) {
    if (!gridApi || !gridColumnApi) {
        console.error('Grid API not available');
        return;
    }

    try {
        console.log(`Setting column ${field} visibility to: ${visible}`);
        gridColumnApi.setColumnVisible(field, visible);

        // Force grid to redraw
        gridApi.redrawRows();

        showToast('Info', `${visible ? 'Showing' : 'Hiding'} ${field}`, 'info');
    } catch (error) {
        console.error('Error toggling column visibility:', error);
    }
}

function toggleColumnsDropdown(e) {
    if (e) e.stopPropagation();

    const dropdown = document.getElementById('columnsDropdown');
    const statusDropdown = document.getElementById('statusFilterDropdown');
    const ageDropdown = document.getElementById('ageFilterDropdown');

    if (dropdown) {
        const isShowing = dropdown.classList.contains('show');
        dropdown.classList.toggle('show');
        console.log(`Columns dropdown ${isShowing ? 'hidden' : 'shown'}`);
    }

    // Close other dropdowns
    if (statusDropdown) statusDropdown.classList.remove('show');
    if (ageDropdown) ageDropdown.classList.remove('show');
}

function toggleAllColumns(show) {
    console.log(`${show ? 'Selecting' : 'Deselecting'} all columns`);

    columnCheckboxes.forEach((checkbox, field) => {
        checkbox.checked = show;
        toggleColumnVisibility(field, show);
    });

    showToast('Success', `${show ? 'All columns shown' : 'All columns hidden'}`, 'success');
}

function filterColumnSearch() {
    const search = document.getElementById('columnSearch').value.toLowerCase();
    const columnItems = document.querySelectorAll('.column-item');

    columnItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        item.style.display = text.includes(search) ? '' : 'none';
    });
}

// ============================================================================
// DATA OPERATIONS
// ============================================================================

async function loadData() {
    console.log('Loading data from server...');
    showLoading();

    try {
        const response = await fetch('?handler=GetAssets');
        console.log('Response status:', response.status);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();
        console.log(`Loaded ${data?.length || 0} assets from server`);

        if (data && Array.isArray(data) && data.length > 0) {
            console.log('Sample data:', data[0]);

            const processedData = data.map((asset, index) => ({
                assetID: asset.assetID || 0,
                assetName: asset.assetName || '',
                fortiEDR: asset.fortiEDR || '',
                osType: asset.osType || '',
                domain: asset.domain || '',
                user: asset.user || '',
                os: asset.os || '',
                model: asset.model || '',
                manufacturer: asset.manufacturer || '',
                type: asset.type || '',
                ipAddress: asset.ipAddress || '',
                area: asset.area || '',
                status: asset.status || '',
                macAddress: asset.macAddress || '',
                purchaseDate: asset.purchaseDate || '',
                warrantyDate: asset.warrantyDate || '',
                age: asset.age || calculateAge(asset.purchaseDate),
                serialNumber: asset.serialNumber || '',
                assetTag: asset.assetTag || '',
                remarks: asset.remarks || '',
                location: asset.location || ''
            }));

            console.log('Setting grid data with', processedData.length, 'rows');
            gridApi.setGridOption('rowData', processedData);

            // Initialize column picker checkboxes based on actual column visibility
            setTimeout(() => {
                initializeColumnPickerCheckboxes();
            }, 500);

            showGrid();

        } else {
            console.log('No data found in database');
            hideGrid();
        }

        updateRowCount();
        hideLoading();

    } catch (error) {
        hideLoading();
        console.error('Load error:', error);
        showToast('Error', 'Failed to load data: ' + error.message, 'error');
        hideGrid();
    }
}

function initializeColumnPickerCheckboxes() {
    if (!gridColumnApi) return;

    columnCheckboxes.forEach((checkbox, field) => {
        try {
            const column = gridColumnApi.getColumn(field);
            if (column) {
                const isVisible = column.isVisible();
                checkbox.checked = isVisible;
                console.log(`Column ${field} visibility: ${isVisible}`);
            }
        } catch (error) {
            console.warn(`Could not check visibility for column ${field}:`, error);
        }
    });
}

function addRow() {
    const newRow = createEmptyRow();
    console.log('Creating new row');

    gridApi.applyTransaction({ add: [newRow], addIndex: 0 });
    showGrid();
    updateRowCount();

    const rowCount = gridApi.getDisplayedRowCount();
    console.log('Row added. Total rows now:', rowCount);

    showToast('Success', 'Row added', 'success');
}

function createEmptyRow() {
    return {
        assetID: 0,
        assetName: '',
        fortiEDR: '',
        osType: '',
        domain: '',
        user: '',
        os: '',
        model: '',
        manufacturer: '',
        type: '',
        ipAddress: '',
        area: '',
        status: '',
        macAddress: '',
        purchaseDate: '',
        warrantyDate: '',
        age: '',
        serialNumber: '',
        assetTag: '',
        remarks: '',
        location: ''
    };
}

async function saveChanges() {
    console.log('=== SAVE CHANGES STARTED ===');

    const rowData = [];
    gridApi.forEachNode(node => {
        rowData.push(node.data);
    });

    console.log('Total rows in grid:', rowData.length);

    if (rowData.length === 0) {
        console.error('❌ No rows in grid!');
        showToast('Warning', 'No data to save - grid is empty', 'warning');
        return;
    }

    const nonEmptyRows = rowData.filter((row, index) => {
        if (!row) return false;

        const assetName = row.assetName;
        const hasAssetName = assetName && assetName.toString().trim() !== '';

        if (!hasAssetName) {
            const allKeys = Object.keys(row);
            for (let key of allKeys) {
                if (key === 'rowNum' || key === 'assetID') continue;

                const val = row[key];
                if (val && val.toString().trim() !== '') {
                    return true;
                }
            }
            return false;
        }

        return true;
    });

    console.log('Non-empty rows found:', nonEmptyRows.length);

    if (nonEmptyRows.length === 0) {
        showToast('Warning', 'No data to save (all rows are empty). Please fill at least Asset Name.', 'warning');
        return;
    }

    const cleanedRows = nonEmptyRows.map(row => {
        const cleaned = { ...row };
        delete cleaned.rowNum;
        return cleaned;
    });

    console.log('Cleaned rows to save:', cleanedRows);

    const errors = validateData(cleanedRows);
    if (errors.length > 0) {
        console.error('Validation errors:', errors);
        alert('Validation Errors:\n\n' + errors.join('\n'));
        return;
    }

    console.log('✅ Validation passed');

    showLoading();

    try {
        const token = document.querySelector('input[name="__RequestVerificationToken"]')?.value || '';

        if (!token) {
            console.error('❌ CSRF token not found!');
            showToast('Error', 'Security token missing. Please refresh the page.', 'error');
            hideLoading();
            return;
        }

        console.log('✅ CSRF Token found');

        const response = await fetch('?handler=SaveAssetsBatch', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'RequestVerificationToken': token
            },
            body: JSON.stringify(cleanedRows)
        });

        console.log('Response status:', response.status);

        if (!response.ok) {
            const errorText = await response.text();
            console.error('Response error:', errorText);
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const result = await response.json();
        console.log('✅ Server response:', result);

        if (result.success) {
            showToast('Success', result.message || 'Changes saved successfully', 'success');
            setTimeout(() => loadData(), 1500);
        } else {
            showToast('Error', result.message || 'Failed to save', 'error');
            if (result.errors && result.errors.length > 0) {
                console.error('Server validation errors:', result.errors);
                alert('Server Errors:\n\n' + result.errors.join('\n'));
            }
        }
    } catch (error) {
        console.error('❌ Save error:', error);
        showToast('Error', 'Failed to save: ' + error.message, 'error');
    } finally {
        hideLoading();
        console.log('=== SAVE CHANGES ENDED ===');
    }
}

function validateData(data) {
    const errors = [];
    const tags = new Set();

    data.forEach((row, i) => {
        const name = (row.assetName || '').toString().trim();

        if (!name) {
            errors.push(`Row ${i + 1}: Asset Name is required`);
        }

        if (row.assetTag && row.assetTag.trim()) {
            const tag = row.assetTag.trim().toLowerCase();
            if (tags.has(tag)) {
                errors.push(`Row ${i + 1}: Duplicate Asset Tag "${row.assetTag}"`);
            } else {
                tags.add(tag);
            }
        }
    });

    return errors;
}

async function deleteAll() {
    const rowCount = gridApi.getDisplayedRowCount();
    if (rowCount === 0) {
        showToast('Info', 'No data to delete', 'warning');
        return;
    }

    if (!confirm(`Delete all ${rowCount} rows? This will delete them from the database permanently. This cannot be undone.`)) return;

    showLoading();

    try {
        const assetIDs = [];
        gridApi.forEachNode(node => {
            if (node.data.assetID && node.data.assetID > 0) {
                assetIDs.push(node.data.assetID);
            }
        });

        console.log('Deleting asset IDs:', assetIDs);

        if (assetIDs.length > 0) {
            const token = document.querySelector('input[name="__RequestVerificationToken"]')?.value || '';

            const response = await fetch('?handler=DeleteAllAssets', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'RequestVerificationToken': token
                },
                body: JSON.stringify(assetIDs)
            });

            const result = await response.json();

            if (!result.success) {
                hideLoading();
                showToast('Error', result.message || 'Failed to delete all', 'error');
                return;
            }

            showToast('Success', result.message || 'All assets deleted from database', 'success');
        }

        gridApi.setGridOption('rowData', []);
        hideGrid();
        updateRowCount();

        hideLoading();
    } catch (error) {
        hideLoading();
        console.error('Delete all error:', error);
        showToast('Error', 'Failed to delete all: ' + error.message, 'error');
    }
}

function deleteRow(rowNode) {
    if (confirm('Delete this row?')) {
        const assetID = rowNode.data.assetID;
        const assetName = rowNode.data.assetName || 'this asset';

        console.log(`Deleting row with AssetID: ${assetID}`);

        if (assetID && assetID > 0) {
            showLoading();

            fetch(`?handler=DeleteAsset&id=${assetID}`, {
                method: 'POST',
                headers: {
                    'RequestVerificationToken': document.querySelector('input[name="__RequestVerificationToken"]')?.value || ''
                }
            })
                .then(response => response.json())
                .then(result => {
                    hideLoading();

                    if (result.success) {
                        gridApi.applyTransaction({ remove: [rowNode.data] });
                        updateRowCount();

                        if (gridApi.getDisplayedRowCount() === 0) {
                            hideGrid();
                        }

                        showToast('Success', `Deleted ${assetName}`, 'success');
                    } else {
                        showToast('Error', result.message || 'Failed to delete', 'error');
                    }
                })
                .catch(error => {
                    hideLoading();
                    console.error('Delete error:', error);
                    showToast('Error', 'Failed to delete: ' + error.message, 'error');
                });
        } else {
            gridApi.applyTransaction({ remove: [rowNode.data] });
            updateRowCount();

            if (gridApi.getDisplayedRowCount() === 0) {
                hideGrid();
            }

            showToast('Success', 'Row removed', 'success');
        }
    }
}

function duplicateRow(rowNode) {
    const copy = { ...rowNode.data };
    delete copy.assetID;
    copy.assetTag = '';

    gridApi.applyTransaction({ add: [copy] });
    updateRowCount();
    showToast('Success', 'Row duplicated', 'success');
}

// ============================================================================
// PASTE HANDLING
// ============================================================================

function showPasteDialog() {
    const overlay = document.createElement('div');
    overlay.id = 'pasteOverlay';
    overlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0,0,0,0.5);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
    `;

    const dialog = document.createElement('div');
    dialog.style.cssText = `
        background: white;
        padding: 2rem;
        border-radius: 12px;
        width: 90%;
        max-width: 800px;
        max-height: 90vh;
        overflow-y: auto;
        box-shadow: 0 20px 60px rgba(0,0,0,0.3);
    `;

    const pasteableColumns = COLUMNS.filter(col => col.field && col.field !== 'rowNum' && col.editable !== false);

    dialog.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
            <h3 style="margin: 0; color: #1e293b;">Paste Excel Data</h3>
            <button id="closePasteDialog" style="background: none; border: none; font-size: 24px; cursor: pointer; color: #64748b;">×</button>
        </div>
 
        <div style="background: #f8fafc; padding: 1rem; border-radius: 8px; margin-bottom: 1rem;">
            <h4 style="margin: 0 0 0.5rem 0; color: #475569; font-size: 0.9rem;">Paste Mode:</h4>
            <label style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; cursor: pointer;">
                <input type="radio" name="pasteMode" value="full" checked style="width: 18px; height: 18px;">
                <span><strong>Full Row Paste</strong> - Paste all columns from Excel (starts from Asset Name)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 0.5rem; cursor: pointer;">
                <input type="radio" name="pasteMode" value="selective" style="width: 18px; height: 18px;">
                <span><strong>Selective Column Paste</strong> - Choose specific columns to paste into</span>
            </label>
        </div>

        <div id="columnSelectionArea" style="display: none; background: #fff7ed; padding: 1rem; border-radius: 8px; margin-bottom: 1rem; border: 2px solid #fed7aa;">
            <h4 style="margin: 0 0 0.75rem 0; color: #92400e;">Select Target Columns:</h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 0.5rem;">
                ${pasteableColumns.map(col => `
                    <label style="display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem; background: white; border-radius: 6px; cursor: pointer;">
                        <input type="checkbox" class="column-selector" data-field="${col.field}" style="width: 16px; height: 16px;">
                        <span style="font-size: 0.9rem;">${col.headerName}</span>
                    </label>
                `).join('')}
            </div>
            <p style="margin: 0.75rem 0 0 0; color: #92400e; font-size: 0.85rem;">
                <i class="fas fa-info-circle"></i> Select columns in order (left to right) to match your Excel data
            </p>
        </div>
 
        <p style="color: #64748b; margin-bottom: 1rem;">Copy cells from Excel and paste them here (Ctrl+V)</p>
        <textarea id="pasteTextarea" style="
            width: 100%;
            height: 250px;
            padding: 1rem;
            border: 2px solid #e2e8f0;
            border-radius: 8px;
            font-family: 'Courier New', monospace;
            font-size: 14px;
            resize: vertical;
        " placeholder="Paste your Excel data here..."></textarea>
        <div style="display: flex; gap: 1rem; justify-content: flex-end; margin-top: 1rem;">
            <button id="cancelPaste" class="btn btn-secondary">Cancel</button>
            <button id="processPaste" class="btn btn-primary">Import Data</button>
        </div>
    `;

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    const textarea = document.getElementById('pasteTextarea');
    const closeBtn = document.getElementById('closePasteDialog');
    const cancelBtn = document.getElementById('cancelPaste');
    const processBtn = document.getElementById('processPaste');
    const columnSelectionArea = document.getElementById('columnSelectionArea');
    const radios = dialog.querySelectorAll('input[name="pasteMode"]');

    radios.forEach(radio => {
        radio.addEventListener('change', () => {
            columnSelectionArea.style.display = radio.value === 'selective' ? 'block' : 'none';
        });
    });

    const closeDialog = () => overlay.remove();

    closeBtn.addEventListener('click', closeDialog);
    cancelBtn.addEventListener('click', closeDialog);

    processBtn.addEventListener('click', () => {
        const text = textarea.value;
        if (!text.trim()) {
            showToast('Warning', 'Please paste some data first', 'warning');
            return;
        }

        const mode = dialog.querySelector('input[name="pasteMode"]:checked').value;

        if (mode === 'selective') {
            const selectedColumns = Array.from(dialog.querySelectorAll('.column-selector:checked'))
                .map(cb => cb.getAttribute('data-field'));

            if (selectedColumns.length === 0) {
                showToast('Warning', 'Please select at least one column', 'warning');
                return;
            }

            handleSelectivePaste(text, selectedColumns);
        } else {
            handlePasteData(text);
        }

        closeDialog();
    });

    overlay.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeDialog();
    });

    setTimeout(() => textarea.focus(), 100);
}

function handleSelectivePaste(text, selectedColumns) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) {
        showToast('Info', 'No data to paste', 'warning');
        return;
    }

    const delimiter = detectDelimiter(lines[0]);
    const rows = lines.map(line => parseCSVLine(line, delimiter));

    console.log('Selective paste - Selected columns:', selectedColumns);
    console.log('Selective paste - First row data:', rows[0]);

    const newRows = rows.map((row, rowIndex) => {
        const obj = createEmptyRow();
        row.forEach((val, i) => {
            if (i < selectedColumns.length) {
                obj[selectedColumns[i]] = normalizeValue(val, selectedColumns[i]);
            }
        });

        if (rowIndex === 0) {
            console.log('Selective paste - First row mapped:', obj);
        }

        return obj;
    });

    gridApi.applyTransaction({ add: newRows });
    showGrid();
    updateRowCount();
    showToast('Success', `Pasted ${newRows.length} rows into selected columns`, 'success');
}

function handlePasteData(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) {
        showToast('Info', 'No data to paste', 'warning');
        return;
    }

    const delimiter = detectDelimiter(lines[0]);
    const rows = lines.map(line => parseCSVLine(line, delimiter));

    if (rows[0] && rows[0].some(cell => COLUMNS.some(col => col.headerName.toLowerCase() === cell.toLowerCase()))) {
        console.log('Header row detected, removing:', rows[0]);
        rows.shift();
    }

    if (!rows.length) {
        showToast('Info', 'No data rows found', 'warning');
        return;
    }

    const fieldOrder = [
        'assetName', 'fortiEDR', 'osType', 'domain', 'user', 'os', 'model',
        'manufacturer', 'type', 'ipAddress', 'area', 'status', 'macAddress',
        'purchaseDate', 'warrantyDate', 'age', 'serialNumber', 'assetTag',
        'remarks', 'location'
    ];

    console.log('Pasting data. First row:', rows[0]);

    const newRows = rows.map((row, rowIndex) => {
        const obj = createEmptyRow();

        row.forEach((val, colIndex) => {
            if (colIndex < fieldOrder.length) {
                const fieldName = fieldOrder[colIndex];
                obj[fieldName] = normalizeValue(val, fieldName);
            }
        });

        if (rowIndex === 0) {
            console.log('Mapped first row:', obj);
        }

        return obj;
    });

    gridApi.applyTransaction({ add: newRows });
    showGrid();
    updateRowCount();
    showToast('Success', `Pasted ${newRows.length} rows`, 'success');
}

function detectDelimiter(line) {
    const tabs = (line.match(/\t/g) || []).length;
    const commas = (line.match(/,/g) || []).length;
    return tabs > commas ? '\t' : ',';
}

function parseCSVLine(line, delimiter) {
    const result = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const char = line[i];

        if (char === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === delimiter && !inQuotes) {
            result.push(current.trim());
            current = '';
        } else {
            current += char;
        }
    }

    result.push(current.trim());
    return result;
}

function normalizeValue(val, field) {
    if (!val) return '';
    val = val.trim();

    if (field === 'assetTag') {
        const lower = val.toLowerCase();
        if (['n/a', 'na', 'none', '-', ''].includes(lower)) return '';
    }

    if (field === 'purchaseDate' || field === 'warrantyDate') {
        const lower = val.toLowerCase();
        if (['n/a', 'na'].includes(lower)) return '';
    }

    return val;
}

// ============================================================================
// GRID EVENTS
// ============================================================================

function handleCellClick(event) {
    if (event.event.target.closest('.duplicate')) {
        duplicateRow(event.node);
    } else if (event.event.target.closest('.delete')) {
        deleteRow(event.node);
    }
}

function handleCellValueChanged(event) {
    if (event.column.getColId() === 'purchaseDate') {
        const age = calculateAge(event.newValue);
        event.node.setDataValue('age', age);
    }
    updateRowCount();
}

function handleSearch() {
    const searchText = document.getElementById('searchInput').value;
    gridApi.setGridOption('quickFilterText', searchText);
    updateRowCount();
}

// ============================================================================
// HELPERS
// ============================================================================

function calculateAge(purchaseDate) {
    if (!purchaseDate) return '';

    const date = new Date(purchaseDate);
    if (isNaN(date.getTime())) return '';

    const now = new Date();
    let years = now.getFullYear() - date.getFullYear();
    let months = now.getMonth() - date.getMonth();

    if (months < 0) {
        years--;
        months += 12;
    }

    if (now.getDate() < date.getDate()) {
        months--;
        if (months < 0) {
            years--;
            months += 12;
        }
    }

    return `${years} yrs ${months} months`;
}

function updateRowCount() {
    if (!gridApi) return;

    const total = gridApi.getDisplayedRowCount();
    const badge = document.getElementById('rowCountBadge');

    if (badge) {
        badge.innerHTML = `<i class="fas fa-database"></i> ${total} rows`;
    }

    if (total === 0) {
        hideGrid();
    } else {
        showGrid();
    }
}

function showGrid() {
    const emptyState = document.getElementById('emptyState');
    const gridElement = document.getElementById('assetsGrid');

    if (emptyState) {
        emptyState.style.display = 'none';
    }

    if (gridElement) {
        gridElement.classList.add('show');
        gridElement.style.display = 'block';
    }

    console.log('Grid shown');
}

function hideGrid() {
    const emptyState = document.getElementById('emptyState');
    const gridElement = document.getElementById('assetsGrid');

    if (emptyState) {
        emptyState.style.display = 'flex';
    }

    if (gridElement) {
        gridElement.classList.remove('show');
        gridElement.style.display = 'none';
    }

    console.log('Grid hidden, empty state shown');
}

function exportToExcel() {
    const rowCount = gridApi.getDisplayedRowCount();
    if (rowCount === 0) {
        showToast('Warning', 'No data to export', 'warning');
        return;
    }
    window.location.href = '?handler=ExportGridToExcel&gridType=assets';
}

function showLoading() {
    const loading = document.getElementById('loading');
    if (loading) {
        loading.classList.add('show');
    }
}

function hideLoading() {
    const loading = document.getElementById('loading');
    if (loading) {
        loading.classList.remove('show');
    }
}

function showToast(title, message, type = 'success') {
    const toast = document.getElementById('toast');
    const icon = document.getElementById('toastIcon');

    if (!toast || !icon) return;

    document.getElementById('toastTitle').textContent = title;
    document.getElementById('toastMessage').textContent = message;

    icon.className = `fas toast-icon ${type}`;
    if (type === 'success') icon.classList.add('fa-check-circle');
    else if (type === 'error') icon.classList.add('fa-times-circle');
    else if (type === 'warning') icon.classList.add('fa-exclamation-circle');

    toast.classList.add('show');

    setTimeout(() => toast.classList.remove('show'), 3500);
}

function hideToast() {
    const toast = document.getElementById('toast');
    if (toast) {
        toast.classList.remove('show');
    }
}