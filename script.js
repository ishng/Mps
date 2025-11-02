/* ==================================== */
/* == JAVASCRIPT LOGIC == */
/* ==================================== */

// Global variables
let isLoggedIn = false;
let currentUserRole = ''; // 'admin' or 'user'
let adminCredentials = { username: 'admin', password: 'admin' };
let userCredentials = { username: 'user', password: 'user' };

let viewListItems = [];
let historyItems = [];
let currentReceipt = null;
let updateInterval;

// Parking Rates (PHP)
const FLAT_RATE_PHP = 50.00; // Flat fee for up to 24 hours
const PENALTY_THRESHOLD_MINUTES = 24 * 60; // 24 hours in minutes
const PENALTY_RATE_PER_HOUR_PHP = 20.00; // Penalty per hour after 24 hours

// --- Data Persistence ---
function saveData() {
    localStorage.setItem('parkRentalViewList', JSON.stringify(viewListItems));
    localStorage.setItem('parkRentalHistory', JSON.stringify(historyItems));
    localStorage.setItem('parkRentalAdminUsername', adminCredentials.username);
    localStorage.setItem('parkRentalAdminPassword', adminCredentials.password);
    localStorage.setItem('parkRentalUserUsername', userCredentials.username);
    localStorage.setItem('parkRentalUserPassword', userCredentials.password);
}

function loadData() {
    const storedViewList = localStorage.getItem('parkRentalViewList');
    const storedHistory = localStorage.getItem('parkRentalHistory');
    const storedAdminUsername = localStorage.getItem('parkRentalAdminUsername');
    const storedAdminPassword = localStorage.getItem('parkRentalAdminPassword');
    const storedUserUsername = localStorage.getItem('parkRentalUserUsername');
    const storedUserPassword = localStorage.getItem('parkRentalUserPassword');

    if (storedViewList) viewListItems = JSON.parse(storedViewList);
    if (storedHistory) historyItems = JSON.parse(storedHistory);
    // Load credentials, maintaining defaults if not set
    if (storedAdminUsername) adminCredentials.username = storedAdminUsername;
    if (storedAdminPassword) adminCredentials.password = storedAdminPassword;
    if (storedUserUsername) userCredentials.username = storedUserUsername;
    if (storedUserPassword) userCredentials.password = storedUserPassword;
}

// --- Utility Functions ---
function getPhilippineDateTime() {
    const now = new Date();
    
    // Options to get MM-DD-YYYY format (en-US locale)
    const dateOptions = { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Manila' };
    // Options to get HH:MM AM/PM format
    const timeOptions = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila' };
    // Options to get HH:MM (24h) format for calculations
    const time24Options = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Manila' };

    // Format: MM-DD-YYYY
    const date = now.toLocaleDateString('en-US', dateOptions).replace(/\//g, '-'); 
    // Format: HH:MM AM/PM
    const time12 = now.toLocaleTimeString('en-US', timeOptions); 
    // Format: HH:MM (24h)
    const time24 = now.toLocaleTimeString('en-US', time24Options); 

    return { date, time24, time12 };
}

function calcDuration(startTime24, endTime24, startDate, endDate) {
    if (!startTime24 || !endTime24 || !startDate || !endDate) return 0;

    try {
        // Assume startDate and endDate are in MM-DD-YYYY format (from getPhilippineDateTime)
        const startParts = startDate.split('-'); // [MM, DD, YYYY]
        const endParts = endDate.split('-');   // [MM, DD, YYYY]
        
        // Convert to YYYY-MM-DD for reliable Date object parsing
        const startFormattedDate = `${startParts[2]}-${startParts[0]}-${startParts[1]}`;
        const endFormattedDate = `${endParts[2]}-${endParts[0]}-${endParts[1]}`;

        // Construct Date objects using PHT timezone offset (+08:00)
        const startDateTime = new Date(`${startFormattedDate}T${startTime24}:00+08:00`); 
        const endDateTime = new Date(`${endFormattedDate}T${endTime24}:00+08:00`); 
        
        if (endDateTime <= startDateTime) return 0;
    
        const durationMs = endDateTime.getTime() - startDateTime.getTime();
        const mins = Math.round(durationMs / (1000 * 60));
    
        return mins;
    } catch (e) {
        console.error("Date calculation error:", e);
        return 0;
    }
}

function formatDuration(minutes) {
    if (minutes === null || minutes === undefined || minutes < 0) return "Calculating...";
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    let result = [];
    if (hours > 0) result.push(`${hours}h`);
    if (remainingMinutes > 0 || minutes === 0) result.push(`${remainingMinutes}m`); 
    
    if (minutes === 0) return '0m';
    
    return result.join(' ');
}

function formatPeso(amount) {
    // Ensure amount is treated as a number and use toLocaleString for proper formatting
    return `₱${Number(amount).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function generateReceiptNumber() {
    const now = new Date();
    const year = now.getFullYear().toString().slice(-2);
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const random = Math.random().toString(36).substr(2, 4).toUpperCase();
    return `PR-${year}${month}-${random}`;
}

// --- Live Duration Update ---
function startUpdateInterval() {
    if (updateInterval) clearInterval(updateInterval);
    updateInterval = setInterval(() => {
        const currentPanelId = document.querySelector('#mainContent > div:not(.hidden)')?.id;
        // Only update lists if the relevant panels are visible
        if (currentPanelId === 'viewListPanel' || currentPanelId === 'dashboardPanel' || currentPanelId === 'paymentPanel') {
            updateViewList();
            updateStats();
            if (currentPanelId === 'paymentPanel') updatePaymentSelect();
        }
    }, 60000); // Update every 60 seconds (1 minute)
}

// --- Sidebar/Login Management ---
function showSidebarLogin(mode) {
    // Hide all login/role sections
    document.getElementById('roleSelectionNav').classList.add('hidden');
    document.getElementById('adminLoginPanelSidebar').classList.add('hidden');
    document.getElementById('userLoginPanelSidebar').classList.add('hidden');
    
    // Remove active state from role selection buttons
    document.querySelectorAll('#roleSelectionNav .nav-item').forEach(item => item.classList.remove('active'));

    if (mode === 'admin') {
        document.getElementById('adminLoginPanelSidebar').classList.remove('hidden');
        document.getElementById('navAdminSelect').classList.add('active');
    } else if (mode === 'user') {
        document.getElementById('userLoginPanelSidebar').classList.remove('hidden');
        document.getElementById('navUserSelect').classList.add('active');
    } else if (mode === 'select') {
        document.getElementById('roleSelectionNav').classList.remove('hidden');
    }
    lucide.createIcons();
}

function submitLogin(role) {
    let usernameInput = '';
    let passwordInput = '';
    let credentials;

    if (role === 'admin') {
        usernameInput = document.getElementById('adminUsername').value.trim();
        passwordInput = document.getElementById('adminPassword').value;
        credentials = adminCredentials;
    } else if (role === 'user') {
        usernameInput = document.getElementById('userUsername').value.trim();
        passwordInput = document.getElementById('userPassword').value;
        credentials = userCredentials;
    }

    if (usernameInput === credentials.username && passwordInput === credentials.password) {
        isLoggedIn = true;
        currentUserRole = role;
        
        // Switch sidebar to Navigation Menu
        document.getElementById('roleSelectionNav').classList.add('hidden');
        document.getElementById('adminLoginPanelSidebar').classList.add('hidden');
        document.getElementById('userLoginPanelSidebar').classList.add('hidden');
        
        // Ipakita ang sidebar footer (Logout button)
        if (document.getElementById('sidebarFooter')) {
            document.getElementById('sidebarFooter').classList.remove('hidden');
        }

        // Itago muna ang admin at user navs
        document.getElementById('adminNav').classList.add('hidden');
        document.getElementById('userNav').classList.add('hidden');

        if (currentUserRole === 'admin') {
            document.getElementById('adminNav').classList.remove('hidden');
            document.getElementById('roleLabel').textContent = 'Admin Mode';
            // Reset active state then show dashboard
            document.querySelectorAll('#adminNav .nav-item').forEach(item => item.classList.remove('active'));
            showPanel('dashboardPanel', 'navAdminDashboard'); 
        } else {
            document.getElementById('userNav').classList.remove('hidden');
            document.getElementById('roleLabel').textContent = 'User Mode';
            // Reset active state then show view list
            document.querySelectorAll('#userNav .nav-item').forEach(item => item.classList.remove('active'));
            showPanel('viewListPanel', 'navUserList'); 
        }
        
        document.getElementById('logoutText').textContent = 'Logout';
        // Clear login fields
        if(role === 'admin') {
            document.getElementById('adminUsername').value = '';
            document.getElementById('adminPassword').value = '';
        } else {
            document.getElementById('userUsername').value = '';
            document.getElementById('userPassword').value = '';
        }
        updateStats();
        startUpdateInterval();
    } else {
        showCustomAlert('Invalid username or password.');
    }
}

function logout() {
    isLoggedIn = false;
    currentUserRole = '';
    
    // Itago ang sidebar footer (Logout button)
    if (document.getElementById('sidebarFooter')) {
        document.getElementById('sidebarFooter').classList.add('hidden');
    }

    // Reset sidebar to Login Select
    document.getElementById('adminNav').classList.add('hidden');
    document.getElementById('userNav').classList.add('hidden');
    showSidebarLogin('select');
    document.getElementById('roleLabel').textContent = 'Status: Not Logged In';
    document.getElementById('logoutText').textContent = 'Exit System';
    
    // Show initial welcome panel in main content
    showPanel('initialWelcome', null);
    
    if (updateInterval) clearInterval(updateInterval);
}

// --- Panel management ---
function showPanel(panelId, navId) {
    if (!isLoggedIn && panelId !== 'initialWelcome') {
        showPanel('initialWelcome', null);
        return;
    }
    
    // Admin only access restriction
    if (currentUserRole === 'user' && (panelId === 'dashboardPanel' || panelId === 'historyPanel' || panelId === 'settingsPanel')) {
        showCustomAlert('Access Denied. You do not have permission to view this panel.');
        // Revert to a panel they can access
        showPanel('viewListPanel', 'navUserList');
        return;
    }

    // Hide all main content panels
    document.querySelectorAll('#mainContent > div').forEach(panel => {
        panel.classList.add('hidden');
    });

    // Show the selected main panel
    const selectedPanel = document.getElementById(panelId);
    if (selectedPanel) {
        selectedPanel.classList.remove('hidden');
    }
    
    // Highlight active sidebar item
    if (navId) {
        // Clear active state for *all* navigation items
        document.querySelectorAll('#sidebar-content .nav-item').forEach(item => item.classList.remove('active'));
        const navItem = document.getElementById(navId);
        if (navItem) { 
            navItem.classList.add('active');
        }
    }

    // Update panel contents as needed
    if (panelId === 'viewListPanel') updateViewList();
    if (panelId === 'historyPanel') updateHistoryList();
    if (panelId === 'paymentPanel') {
        updatePaymentSelect();
        calculateTotal();
    }
    if (panelId === 'dashboardPanel') updateStats();
    if (panelId === 'settingsPanel') loadSettings();
    
    lucide.createIcons();
}

// --- Stats update ---
function updateStats() {
    const activeCount = viewListItems.length;
    
    const totalRevenue = historyItems
        .filter(item => item.isPaid && item.totalFee !== null)
        .reduce((sum, item) => sum + (item.totalFee || 0), 0);

    // Check if elements exist before updating
    if (document.getElementById('activeVehiclesCount')) document.getElementById('activeVehiclesCount').textContent = activeCount;
    if (document.getElementById('totalRevenue')) document.getElementById('totalRevenue').textContent = formatPeso(totalRevenue);
}

// --- Vehicle list management ---
function addItem() {
    const plateNumber = document.getElementById("plateNumberInput").value.trim();
    const vehicleType = document.getElementById("vehicleTypeInput").value;
    const carModel = document.getElementById("carModelInput").value;
    const color = document.getElementById("colorInput").value;

    if (!plateNumber || !vehicleType || !carModel || !color) {
        alert("Please fill in all vehicle details.");
        return;
    }

    const now = new Date();
    const date = now.toLocaleDateString();
    const timeIn = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const viewListBody = document.getElementById("viewListBody");
    const newRow = document.createElement("tr");

    newRow.innerHTML = `
        <td>
            <strong>${plateNumber}</strong><br>
            <small>${vehicleType} - ${carModel} (${color})</small>
        </td>
        <td>${date}</td>
        <td>${timeIn}</td>
        <td>0h 00m</td>
        <td><span style="color: green; font-weight: bold;">Active</span></td>
        <td>
            <button class="button button-danger" onclick="checkoutVehicle(this)">Check Out</button>
        </td>
    `;

    viewListBody.appendChild(newRow);

    // Reset inputs
    document.getElementById("plateNumberInput").value = "";
    document.getElementById("vehicleTypeInput").value = "";
    document.getElementById("carModelInput").value = "";
    document.getElementById("colorInput").value = "";

    // Update active vehicle counter if exists
    const countElem = document.getElementById("activeVehiclesCount");
    if (countElem) {
        countElem.textContent = viewListBody.children.length;
    }

    // Hide "no vehicles" message
    document.getElementById("noVehicles")?.classList.add("hidden");
}

function removeItem(id) {
    const { time24: nowTime24, time12: nowTime12, date: nowTimeDate } = getPhilippineDateTime();
    const itemIndex = viewListItems.findIndex(item => item.id === id);
    
    if (itemIndex > -1) {
        const data = viewListItems[itemIndex];
        
        // Calculate duration before removing
        const duration = calcDuration(data.timeIn, nowTime24, data.dateIn, nowTimeDate); 
        
        const historyEntry = {
            id: data.id,
            item: data.item,
            dateIn: data.dateIn,
            timeIn: data.timeIn12h,
            dateOut: nowTimeDate,
            timeOut: nowTime12,
            durationMinutes: duration,
            totalFee: null,
            isPaid: false
        };
        
        historyItems.unshift(historyEntry); // Add to the start of history (most recent first)
        viewListItems.splice(itemIndex, 1); // Remove from active list
        
        // Kung user/admin ang nag-check out, dalhin sila sa payment panel
        if (currentUserRole === 'user' || currentUserRole === 'admin') {
            // Gumawa ng slight delay para mag-update ang lists
            setTimeout(() => {
                updateViewList(); // Ensure viewList is updated before navigating
                updateHistoryList();
                showPanel('paymentPanel', currentUserRole === 'admin' ? 'navPayment' : 'navUserPayment');
            }, 50); 
        } else {
            updateViewList();
            updateHistoryList();
        }
        
        updateStats();
        saveData();
        showCustomAlert(`Vehicle **${data.item}** checked out. Process payment now in the Payment Panel.`);
    }
}

function updateViewList() {
    const body = document.getElementById('viewListBody');
    const noVehicles = document.getElementById('noVehicles');
    const table = document.getElementById('viewListTable');
    
    // Check kung existing ang mga element bago gamitin
    if (!body || !noVehicles || !table) return;

    body.innerHTML = '';
    
    if (viewListItems.length === 0) {
        noVehicles.classList.remove('hidden');
        table.style.display = 'none';
        return;
    }
    
    noVehicles.classList.add('hidden');
    table.style.display = 'table';
    
    viewListItems.forEach((data) => {
        // Use current Philippine time for duration calculation
        const { time24: currentTime24, date: currentDate } = getPhilippineDateTime();
        const currentDuration = calcDuration(data.timeIn, currentTime24, data.dateIn, currentDate);
        
        const tr = document.createElement('tr');
        // Inayos ang cell content spacing
        tr.innerHTML = `
            <td style="font-weight: 600;">${data.item}</td>
            <td>${data.dateIn}</td>
            <td>${data.timeIn12h}</td>
            <td style="font-weight: 600;">${formatDuration(currentDuration)}</td>
            <td><span class="status-tag status-parked">Parked</span></td>
            <td><button class="button button-danger" onclick="removeItem('${data.id}')" style="padding: 8px 12px; font-size: 14px; width: auto;"><i data-lucide="log-out" style="width: 14px; height: 14px;"></i> Check Out</button></td>
        `;
        body.appendChild(tr);
    });
    
    lucide.createIcons();
}

// --- History management ---
function updateHistoryList() {
    const tbody = document.getElementById('historyTable');
    const noHistory = document.getElementById('noHistory');

    // Check kung existing ang mga element bago gamitin
    if (!tbody || !noHistory) return;
    
    tbody.innerHTML = '';
    
    if (historyItems.length === 0) {
        noHistory.classList.remove('hidden');
        return;
    }
    
    noHistory.classList.add('hidden');
    
    // Sort by latest check-out time first
    const sortedHistory = [...historyItems].sort((a, b) => {
        // Use full date/time strings for reliable sorting (assuming MM-DD-YYYY format)
        const dateA = a.dateOut.split('-'); // [MM, DD, YYYY]
        const dateB = b.dateOut.split('-'); // [MM, DD, YYYY]
        
        // Convert to YYYY-MM-DD for reliable Date object parsing
        const timeAString = `${dateA[2]}-${dateA[0]}-${dateA[1]}T${a.timeOut.split(' ')[0]}:00+08:00`;
        const timeBString = `${dateB[2]}-${dateB[0]}-${dateB[1]}T${b.timeOut.split(' ')[0]}:00+08:00`;

        const timeA = new Date(timeAString); 
        const timeB = new Date(timeBString);
        return timeB.getTime() - timeA.getTime();
    });

    sortedHistory.forEach(item => {
        const tr = document.createElement('tr');
        const statusBadge = item.isPaid 
            ? '<span class="status-tag status-paid">Paid</span>'
            : (item.durationMinutes > 0 ? '<span class="status-tag status-parked">Unpaid</span>' : '<span class="status-tag status-error">Error</span>');
        
        const dateDisplay = item.dateOut || item.dateIn;

        tr.innerHTML = `
            <td style="font-weight: 600;">${item.item}</td>
            <td>${dateDisplay}</td>
            <td>${item.timeIn}</td>
            <td>${item.timeOut || 'N/A'}</td>
            <td style="color: ${item.totalFee !== null ? 'var(--success-color)' : 'var(--secondary-color)'}; font-weight: bold;">${item.totalFee !== null ? formatPeso(item.totalFee) : '—'}</td>
            <td>${statusBadge}</td>
        `;
        tbody.appendChild(tr);
    });
    lucide.createIcons();
}

function clearHistory() {
    if (currentUserRole !== 'admin') {
        showCustomAlert("Access Denied. Only an Admin can clear history.");
        return;
    }
    showCustomConfirm("Are you sure you want to clear all history? This cannot be undone.", () => {
        historyItems = [];
        updateHistoryList();
        updateStats();
        saveData();
        showCustomAlert("Parking history cleared.");
    });
}

// --- Payment management ---
function calculateFee(durationInMinutes) {
    if (durationInMinutes === null || durationInMinutes <= 0) {
        return 0;
    }

    let totalAmount = FLAT_RATE_PHP; 

    if (durationInMinutes > PENALTY_THRESHOLD_MINUTES) {
        const excessMinutes = durationInMinutes - PENALTY_THRESHOLD_MINUTES;
        // Use Math.ceil to round up to the nearest hour for penalty calculation
        const excessHours = Math.ceil(excessMinutes / 60);
        totalAmount += (excessHours * PENALTY_RATE_PER_HOUR_PHP);
    }
    return totalAmount;
}

function updatePaymentSelect() {
    const select = document.getElementById('paymentSelect');
    const pendingContainer = document.getElementById('pendingPayments');
    
    // Check kung existing ang mga element bago gamitin
    if (!select || !pendingContainer) return;
    
    select.innerHTML = '<option value="">Choose a vehicle to process payment</option>';
    pendingContainer.innerHTML = '';
    
    const unpaidItems = historyItems.filter(item => !item.isPaid && item.durationMinutes > 0);
    
    if (unpaidItems.length === 0) {
        pendingContainer.innerHTML = `
            <div style="text-align: center; padding: 20px; color: #6b7280; background: #fff; border-radius: 8px; border: 1px solid var(--border-color);">
                <i data-lucide="check-circle" style="width: 32px; height: 32px; margin-bottom: 8px; color: var(--success-color);"></i>
                <p>No pending payments</p>
            </div>
        `;
        // Itago ang duration/total display kung walang pending payment
        if (document.getElementById('paymentDuration')) document.getElementById('paymentDuration').value = '';
        if (document.getElementById('totalPayment')) document.getElementById('totalPayment').textContent = '₱0.00';
        lucide.createIcons();
        return;
    }
    
    unpaidItems.forEach((item) => {
        const estimatedFee = calculateFee(item.durationMinutes);
        
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = `${item.item} - ${item.dateOut} - ${formatPeso(estimatedFee)}`;
        select.appendChild(option);
        
        const pendingItemDiv = document.createElement('div');
        pendingItemDiv.className = 'card'
        pendingItemDiv.style.cssText = 'padding: 15px; margin-bottom: 10px; background: #fffbe6; border: 1px solid #facc15;';
        pendingItemDiv.innerHTML = `
            <div class="flex-between">
                <div>
                    <p style="font-weight: bold;">${item.item}</p>
                    <small style="color: #6b7280;">${item.timeIn} - ${item.timeOut}</small>
                </div>
                <div style="text-align: right;">
                    <p style="font-size: 18px; color: #d97706; font-weight: bold;">${formatPeso(estimatedFee)}</p>
                    <small style="color: #6b7280;">${formatDuration(item.durationMinutes)}</small>
                </div>
            </div>
        `;
        pendingContainer.appendChild(pendingItemDiv);
    });
    
    // Awtomatikong piliin ang unang item kung walang nakapili
    if (select.value === "" && unpaidItems.length > 0) {
        select.value = unpaidItems[0].id;
        updatePaymentInfo();
    } else if (unpaidItems.length > 0) {
        // Tiyakin na ang currently selected item ay nandun pa
        const selectedId = select.value;
        if (!unpaidItems.some(item => item.id === selectedId)) {
            select.value = unpaidItems[0].id;
            updatePaymentInfo();
        } else {
             // If a valid item is already selected, just update the info
            updatePaymentInfo();
        }
    }
    
    lucide.createIcons();
}

function updatePaymentInfo() {
    const select = document.getElementById('paymentSelect');
    const selectedItemId = select.value;
    const selectedItem = historyItems.find(item => item.id === selectedItemId);

    if (selectedItem) {
        if (document.getElementById('paymentDuration')) {
            document.getElementById('paymentDuration').value = formatDuration(selectedItem.durationMinutes);
        }
    } else {
        if (document.getElementById('paymentDuration')) {
            document.getElementById('paymentDuration').value = '';
        }
    }
    calculateTotal();
}

function calculateTotal() {
    const select = document.getElementById('paymentSelect');
    const selectedItemId = select.value;
    const selectedItem = historyItems.find(item => item.id === selectedItemId);
    
    let totalAmount = 0;

    if (selectedItem && selectedItem.durationMinutes !== null) {
        totalAmount = calculateFee(selectedItem.durationMinutes);
    }

    // Check kung existing ang element bago i-update
    if (document.getElementById('totalPayment')) {
        document.getElementById('totalPayment').textContent = formatPeso(totalAmount);
    }
}

function confirmPayment() {
    const select = document.getElementById('paymentSelect');
    const selectedItemId = select.value;
    
    if (!selectedItemId) {
        showCustomAlert('Please select a vehicle to process payment.');
        return;
    }

    const itemIndex = historyItems.findIndex(item => item.id === selectedItemId);

    if (itemIndex > -1) {
        const itemToPay = historyItems[itemIndex];
        const totalFeeForConfirmation = calculateFee(itemToPay.durationMinutes);

        // Update the history item
        historyItems[itemIndex].totalFee = totalFeeForConfirmation;
        historyItems[itemIndex].isPaid = true;

        let receiptRateDisplay = '';
        let penaltyAmount = 0;
        
        if (itemToPay.durationMinutes > PENALTY_THRESHOLD_MINUTES) {
            const excessMinutes = itemToPay.durationMinutes - PENALTY_THRESHOLD_MINUTES;
            const excessHours = Math.ceil(excessMinutes / 60);
            penaltyAmount = excessHours * PENALTY_RATE_PER_HOUR_PHP;
            receiptRateDisplay = `Base: ₱${FLAT_RATE_PHP.toFixed(2)} + Penalty: ₱${penaltyAmount.toFixed(2)} (${excessHours}h)`;
        } else {
            receiptRateDisplay = `Flat Rate: ₱${FLAT_RATE_PHP.toFixed(2)}`;
        }

        currentReceipt = {
            number: generateReceiptNumber(),
            vehicle: itemToPay.item,
            dateIn: itemToPay.dateIn,
            timeIn: itemToPay.timeIn,
            dateOut: itemToPay.dateOut,
            timeOut: itemToPay.timeOut,
            duration: formatDuration(itemToPay.durationMinutes),
            rate: receiptRateDisplay,
            total: formatPeso(totalFeeForConfirmation),
            timestamp: getPhilippineDateTime().time12
        };

        displayReceipt();
        showPanel('receiptPanel', null);
        updateStats();
        saveData();
        updatePaymentSelect(); // Refresh payment list
        showCustomAlert(`Payment confirmed for **${itemToPay.item}**! Total: ${formatPeso(totalFeeForConfirmation)}`);
    } else {
        showCustomAlert('Selected vehicle not found in history.');
    }
}

// --- Settings Management ---
function loadSettings() {
    // Check kung existing ang element bago i-update
    if (document.getElementById('newAdminUsername')) document.getElementById('newAdminUsername').value = adminCredentials.username;
    if (document.getElementById('newAdminPassword')) document.getElementById('newAdminPassword').value = adminCredentials.password;
    if (document.getElementById('newUserUsername')) document.getElementById('newUserUsername').value = userCredentials.username;
    if (document.getElementById('newUserPassword')) document.getElementById('newUserPassword').value = userCredentials.password;
}

function saveSettings() {
    // Check kung existing ang element bago basahin ang value
    const newAdminUsernameInput = document.getElementById('newAdminUsername');
    const newAdminPasswordInput = document.getElementById('newAdminPassword');
    const newUserUsernameInput = document.getElementById('newUserUsername');
    const newUserPasswordInput = document.getElementById('newUserPassword');

    if (!newAdminUsernameInput || !newAdminPasswordInput || !newUserUsernameInput || !newUserPasswordInput) {
        showCustomAlert('Missing setting input fields in HTML.');
        return;
    }
    
    const newAdminUsername = newAdminUsernameInput.value.trim();
    const newAdminPassword = newAdminPasswordInput.value.trim();
    const newUserUsername = newUserUsernameInput.value.trim();
    const newUserPassword = newUserPasswordInput.value.trim();
    
    // Basic validation
    if (!newAdminUsername || !newAdminPassword || !newUserUsername || !newUserPassword) {
        showCustomAlert('All username and password fields must be filled.');
        return;
    }
    
    adminCredentials.username = newAdminUsername;
    adminCredentials.password = newAdminPassword;
    userCredentials.username = newUserUsername;
    userCredentials.password = newUserPassword;
    saveData();
    showCustomAlert('Settings saved successfully!');
    showPanel('dashboardPanel', 'navAdminDashboard');
}

// --- Receipt handling ---
function displayReceipt() {
    if (currentReceipt) {
        const content = document.getElementById('receiptContent');
        // Check kung existing ang element bago i-update
        if (!content) return;
        
        content.innerHTML = `
            <div style="text-align: center; border-bottom: 1px dashed #6b7280; padding-bottom: 10px; margin-bottom: 10px;">
                <div style="font-size: 18px; font-weight: bold; color: var(--primary-dark);">Park Rental System</div>
                <div style="font-size: 14px; color: var(--secondary-color);">Official Parking Receipt</div>
            </div>
            <div class="flex-between"><span>Receipt #:</span><span style="font-weight: 600;">${currentReceipt.number}</span></div>
            <div class="flex-between"><span>Vehicle:</span><span>${currentReceipt.vehicle}</span></div>
            <div class="flex-between"><span>Time In:</span><span>${currentReceipt.timeIn} (${currentReceipt.dateIn})</span></div>
            <div class="flex-between"><span>Time Out:</span><span>${currentReceipt.timeOut} (${currentReceipt.dateOut})</span></div>
            <div class="flex-between"><span>Duration:</span><span>${currentReceipt.duration}</span></div>
            <div class="flex-between" style="margin-bottom: 10px;"><span>Rate Breakdown:</span><span style="font-size: 12px; text-align: right;">${currentReceipt.rate}</span></div>
            <div style="border-top: 1px dashed #6b7280; padding-top: 10px; margin-top: 10px; font-weight: bold; font-size: 14px;">
                <div class="flex-between">
                    <span>TOTAL PAID:</span>
                    <span style="font-size: 20px; color: var(--success-color);">${currentReceipt.total}</span>
                </div>
            </div>
            <div style="text-align: center; margin-top: 15px;">
                <p style="font-size: 12px; color: var(--secondary-color);">Thank you for parking with us!</p>
                <small style="font-size: 10px; color: #94a3b8;">Processed at ${currentReceipt.timestamp}</small>
            </div>
        `;
    }
}

function printReceipt() {
    // Use browser's built-in print function, relying on the @media print CSS styling
    window.print();
}

// --- Custom Alert/Confirm Modals ---
function showCustomAlert(message) {
    const alertModal = document.createElement('div');
    alertModal.style.cssText = `position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.6); display: flex; justify-content: center; align-items: center; z-index: 1000;`;
    alertModal.innerHTML = `
        <div class="card" style="max-width: 400px; text-align: center; padding: 30px; border-radius: 12px;">
            <h3 style="margin-bottom: 20px; color: #1e293b;">Notification</h3>
            <p style="margin-bottom: 30px; color: #374151; font-weight: 500;">${message.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')}</p>
            <button class="button" style="width: 100%;" onclick="this.closest('.card').parentElement.remove()">OK</button>
        </div>
    `;
    document.body.appendChild(alertModal);
}

function showCustomConfirm(message, onConfirm) {
    const confirmModal = document.createElement('div');
    confirmModal.style.cssText = `position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.6); display: flex; justify-content: center; align-items: center; z-index: 1000;`;
    
    // Function to close the modal
    const close = () => confirmModal.remove();

    confirmModal.innerHTML = `
        <div class="card" style="max-width: 400px; text-align: center; padding: 30px; border-radius: 12px;">
            <h3 style="margin-bottom: 20px; color: #1e293b;">Confirm Action</h3>
            <p style="margin-bottom: 30px; color: #374151; font-weight: 500;">${message}</p>
            <div style="display: flex; gap: 15px; justify-content: center;">
                <button class="button button-secondary" onclick="this.closest('.card').parentElement.remove()">Cancel</button>
                <button class="button button-danger" id="confirmButton">Confirm</button>
            </div>
        </div>
    `;
    
    // Attach the confirm logic
    document.body.appendChild(confirmModal);
    
    const confirmButton = document.getElementById('confirmButton');
    if (confirmButton) {
        confirmButton.onclick = () => {
            onConfirm();
            close();
        };
    }
}

// --- Initialization ---
function init() {
    loadData();
    showPanel('initialWelcome', null);
    showSidebarLogin('select');
    lucide.createIcons(); 
}

window.onload = init; // Start the system when the window loads