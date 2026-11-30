import * as encryption from "./encryption_and_security.js"
import * as firestore from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import * as globals from "./global_variables.js"
import * as common from "./common.js"
import * as XLSX from "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm";
import { setInfo } from "./global_variables.js"

export var firebaseDatabase
export var firebaseAuthentication
export var accessLevel 
export var sellersNames

export function updateVariables(accessLevel, sellers) {
    sessionStorage.setItem("accessLevel", accessLevel)
    sessionStorage.setItem("sellerName1", sellers[0])
    sessionStorage.setItem("sellerName2", sellers[1])
}

export async function init() {
    const tempAccess = sessionStorage.getItem("accessLevel")
    sellersNames = [sessionStorage.getItem("sellerName1"), sessionStorage.getItem("sellerName2")]
    if (tempAccess != null) {
        await encryption.updateFirebaseReferences()
        firebaseDatabase = encryption.firebaseDatabase
        firebaseAuthentication = encryption.firebaseAuthentication
        accessLevel = tempAccess // set once, at login, not re-derived every page
        setInfo(await getGradesInfo())
        if (location.href.split('/').pop() != "homepage.html") {
            if (!encryption.isPageAccessible(location.href, accessLevel)) {
                location.href="./homepage.html"
            }
            else if (sessionStorage.getItem("wantedLocation") != null && location.href.split('/').pop() != sessionStorage.getItem("wantedLocation").split('/').pop()) {
                location.href = sessionStorage.getItem("wantedLocation")
                sessionStorage.removeItem("wantedLocation")
            }
            common.add_navigation_footer(accessLevel)
        }
    }
    else {
        sessionStorage.setItem("wantedLocation", location.href)
        location.href="./login.html"
    }
}

export function getCurrentTimestamp() {
    return Math.floor(Date.now() / 1000)
}

// export function convertDatabaseDataToIntended(input) {
//     return input.replace(/\{(\d+)\}/g, (_, asciiCode) => {
//         return String.fromCharCode(Number(asciiCode));
//     });
// }


// export function sanitizeDatabaseInput(input) {
//     const specialChars = {
//         '.': `{${'.'.charCodeAt(0)}}`,
//         '#': `{${'#'.charCodeAt(0)}}`,
//         '$': `{${'$'.charCodeAt(0)}}`,
//         '[': `{${'['.charCodeAt(0)}}`,
//         ']': `{${']'.charCodeAt(0)}}`
//     };
//     return input.replace(/[.#$\[\]]/g, char => specialChars[char]);
// }

export async function getAllItems(alsoPriceHistory = false) {
    const querySnapshot = await firestore.getDocs(
        firestore.query(firestore.collection(firebaseDatabase, "ITEMS"), firestore.where("ADDED_TIMESTAMP", "!=", 0), firestore.orderBy("ADDED_TIMESTAMP"))
    );

    const resultingArray = await Promise.all(
        querySnapshot.docs.map(async (doc) => {
            if (alsoPriceHistory) {
                const priceHistorySnapshot = await firestore.getDocs(
                    firestore.collection(firebaseDatabase, "ITEMS", doc.id, "PRICE_HISTORY")
                );
    
                const tempArray = priceHistorySnapshot.docs.map((phDoc) => ({
                    UUID: phDoc.id,
                    data: phDoc.data(),
                }));
    
                return {
                    UUID: doc.id,
                    data: doc.data(),
                    price_history: tempArray,
                };
            }
            else {
                return {
                    UUID: doc.id,
                    data: doc.data()
                };
            }
        })
    );

    return resultingArray;
}

export async function getItemsDataForPurchases() {
    const querySnapshot = await firestore.getDocs(
        firestore.query(firestore.collection(firebaseDatabase, "ITEMS"), firestore.where("IS_ACTIVE", "==", true), firestore.orderBy("ADDED_TIMESTAMP"))
    );

    var namesArray = []
    var uuidsArray = []
    var pricesArray = []

    querySnapshot.forEach((doc) => {
        namesArray.push(doc.data()["NAMES"])
        uuidsArray.push(doc.id)
        pricesArray.push(doc.data()["CURRENT_PRICE"])
    })

    return {
        names: namesArray,
        UUIDs: uuidsArray,
        prices: pricesArray,
    };
}

export async function updateItems(originalItems, newItems) {
    await newItems.forEach(async (newItem, index) => {
        const itemRef = firestore.doc(firebaseDatabase, "ITEMS", newItem.UUID)
        if (index < originalItems.length) {
            var oldItem = originalItems[index]
            var changes = {}

            var anyChanges = false
            var addPriceHistory = false

            if (oldItem["data"]["NAMES"] != newItem["data"]["NAMES"]) {
                changes["NAMES"] = newItem["data"]["NAMES"]
                anyChanges = true
            }
            if (oldItem["data"]["IS_ACTIVE"] != newItem["data"]["IS_ACTIVE"]) {
                changes["IS_ACTIVE"] = newItem["data"]["IS_ACTIVE"]
                anyChanges = true
            }
            if (oldItem["data"]["CURRENT_PRICE"] != newItem["data"]["CURRENT_PRICE"]) {
                addPriceHistory = true
                changes["CURRENT_PRICE"] = newItem["data"]["CURRENT_PRICE"]
                anyChanges = true
            }

            if (anyChanges) {
                await firestore.updateDoc(itemRef, changes)
            }

            if (addPriceHistory) {
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", newItem.UUID, "PRICE_HISTORY", crypto.randomUUID()), {"TIMESTAMP" : getCurrentTimestamp(), "PRICE" : newItem["data"]["CURRENT_PRICE"]})
            }
        }
        else {
            await firestore.setDoc(itemRef, newItem["data"])
            await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", newItem.UUID, "PRICE_HISTORY", crypto.randomUUID()), {"TIMESTAMP" : getCurrentTimestamp(), "PRICE" : newItem["data"]["CURRENT_PRICE"]})
        }
    });
}


// returns a map containing the customers as pure data, and also the names as a map to the UUID, for fuzzy search
export async function getCustomersFromGrades(grades, alsoNoGrades = true) {
    if (alsoNoGrades) {
        var orStatement = firestore.where("GRADE", "==", "N/A")
        for (var i = 0; i < grades.length; i++) {
            orStatement = firestore.or(orStatement, firestore.where("GRADE", "==", String(grades[i])))
        }
    }
    else {
        var orStatement = firestore.where("GRADE", "==", String(grades[0]))
        for (var i = 1; i < grades.length; i++) {
            orStatement = firestore.or(orStatement, firestore.where("GRADE", "==", String(grades[i])))
        }
    }
    const querySnapshot = await firestore.getDocs(
        firestore.query(firestore.collection(firebaseDatabase, "CUSTOMERS"), orStatement, firestore.orderBy("GRADE"))
    );

    const nameUUIDMap = {}
    const resultingArray = []

    querySnapshot.forEach((doc) => {
        resultingArray.push({
            UUID: doc.id,
            data: doc.data()
        })
        nameUUIDMap[[doc.data()["NAME"]]] = doc.id
    })

    return {
        names: nameUUIDMap,
        full_data: resultingArray
    };
}

export async function getCustomersFromGradesOriginalData(grades) {
    var orStatement = firestore.where("GRADE", "==", "N/A")
    for (var i = 0; i < grades.length; i++) {
        orStatement = firestore.or(orStatement, firestore.where("GRADE", "==", String(grades[i])))
    }
    const querySnapshot = await firestore.getDocs(
        firestore.query(firestore.collection(firebaseDatabase, "CUSTOMERS"), orStatement, firestore.orderBy("GRADE"))
    );

    const resultingMap = {}

    querySnapshot.forEach((doc) => {
        resultingMap[[doc.id]] = doc.data()
    })

    return resultingMap
}

export async function getCustomersInRoom(roomNumber, grades, forceCache = true) {
    var orStatement = firestore.where("GRADE", "==", String(grades[0]))
    for (var i = 1; i < grades.length; i++) {
        orStatement = firestore.or(orStatement, firestore.where("GRADE", "==", String(grades[i])))
    }

    const q = firestore.query(
        firestore.collection(firebaseDatabase, "CUSTOMERS"),
        firestore.and(firestore.where("ROOM_NUMBER", "==", String(roomNumber)), orStatement)
    )
    const querySnapshot = forceCache
        ? await firestore.getDocsFromCache(q)
        : await firestore.getDocs(q)

    var resultingMap = {}

    querySnapshot.forEach((doc) => {
        resultingMap[doc.data()["NAME"]] = doc.data()["CURRENT_DEBT"][globals.getOperatingGrade()]
    })

    return resultingMap
}

export async function updateCustomers(originalCustomers, newCustomers) {
    console.log(newCustomers)
    await newCustomers.forEach(async (newCustomer, index) => {
        const customerRef = firestore.doc(firebaseDatabase, "CUSTOMERS", newCustomer.UUID)
        if (index < originalCustomers.length) {
            var oldCustomer = originalCustomers[index]
            var changes = {}

            var anyChanges = false
            var debtChange = false

            if (oldCustomer["data"]["NAME"] != newCustomer["data"]["NAME"]) {
                changes["NAME"] = newCustomer["data"]["NAME"]
                anyChanges = true
            }
            if (oldCustomer["data"]["CURRENT_DEBT"] != newCustomer["data"]["CURRENT_DEBT"]) {
                debtChange = true
            }
            if (oldCustomer["data"]["CUSTOMER_TYPE"] != newCustomer["data"]["CUSTOMER_TYPE"]) {
                changes["CUSTOMER_TYPE"] = newCustomer["data"]["CUSTOMER_TYPE"]
                anyChanges = true
            }
            if (oldCustomer["data"]["PHONE_NUMBER"] != newCustomer["data"]["PHONE_NUMBER"]) {
                changes["PHONE_NUMBER"] = newCustomer["data"]["PHONE_NUMBER"]
                anyChanges = true
            }
            if (oldCustomer["data"]["ROOM_NUMBER"] != newCustomer["data"]["ROOM_NUMBER"]) {
                changes["ROOM_NUMBER"] = newCustomer["data"]["ROOM_NUMBER"]
                anyChanges = true
            }

            if (Object.hasOwn(changes, "CUSTOMER_TYPE")) {
                if (changes["CUSTOMER_TYPE"] != "פנימיסט") {
                    changes["ROOM_NUMBER"] = "N/A"
                }
                if (changes["CUSTOMER_TYPE"] == "צוות") {
                    changes["GRADE"] = "N/A"
                }
            }

            if (anyChanges) {
                await firestore.updateDoc(customerRef, changes)
            }
        }
        else {
            if (newCustomer["data"]["CUSTOMER_TYPE"] != "פנימיסט") {
                newCustomer["data"]["ROOM_NUMBER"] = "N/A"
            }
            if (newCustomer["data"]["CUSTOMER_TYPE"] == "צוות") {
                newCustomer["data"]["GRADE"] = "N/A"
            }
            const diff = newCustomer["data"]["CURRENT_DEBT"][globals.getOperatingGrade()]
            if (diff != 0) {
                newCustomer["data"]["CURRENT_DEBT"][globals.getOperatingGrade()] = 0
            }
            await firestore.setDoc(customerRef, newCustomer["data"])

            if (diff > 0) { // means his debt grew, fake purchase should be logged
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", "FAKE_ITEM"), {"CURRENT_PRICE": diff})
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", "FAKE_ITEM", "PRICE_HISTORY", crypto.randomUUID()), {"PRICE": diff, "TIMESTAMP": getCurrentTimestamp()})
                await savePurchase(newCustomer.UUID, "FAKE_ITEM", 1, diff)
            }
            else if (diff < 0) { // means his debt shrank, fake payment should be logged
                await savePayment(newCustomer.UUID, -diff, "מזומן")
            }
        }
    });
    await updateOperatorsNames(globals.getOperatingGrade(), newCustomers)
}

export async function savePurchase(customerUUID, itemUUID, amount, totalPrice, purchaseUUID = crypto.randomUUID(), tipAmount = 0) {
    const purchaseRef = firestore.doc(firebaseDatabase, "PURCHASES", purchaseUUID)
    await firestore.setDoc(purchaseRef, {
        "CUSTOMER": customerUUID,
        "AMOUNT": parseInt(amount),
        "ITEM": firestore.doc(firebaseDatabase, "ITEMS", itemUUID),
        "OPERATING_GRADE": globals.getOperatingGrade(),
        "PRICE": totalPrice,
        "SELLERS_NAMES": sellersNames,
        "TIMESTAMP": getCurrentTimestamp(),
        "TIP_AMOUNT": tipAmount
    })
    await modifyDebt(customerUUID, totalPrice + tipAmount)
    await firestore.updateDoc(
        firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
            ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(totalPrice + tipAmount)
        }
    )
}

export async function savePayment(customerUUID, paymentSize, paymentMethod, purchaseUUID = crypto.randomUUID()) {
    const paymentRef = firestore.doc(firebaseDatabase, "PAYMENTS", purchaseUUID)
    await firestore.setDoc(paymentRef, {
        "CUSTOMER": customerUUID,
        "METHOD": paymentMethod,
        "OPERATING_GRADE": globals.getOperatingGrade(),
        "PAYMENT_SIZE": paymentSize,
        "SELLERS_NAMES": sellersNames,
        "TIMESTAMP": getCurrentTimestamp()
    })
    await modifyDebt(customerUUID, -paymentSize)
    await firestore.updateDoc(
        firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
            ["CLAIMED_REVENUE." + globals.getOperatingGrade() + "." + paymentMethod]: firestore.increment(paymentSize),
            ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(-paymentSize)
        }
    )
}

async function modifyDebt(customerUUID, modifyAmount) {
    const customerRef = firestore.doc(firebaseDatabase, "CUSTOMERS", customerUUID)
    await firestore.updateDoc(customerRef, {
        ["CURRENT_DEBT." + globals.getOperatingGrade()]: firestore.increment(modifyAmount)
    })
}

export function parseSheet(file) {
    return new Promise((resolve, reject) => {
        if (!file) return resolve(null);

        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                resolve(XLSX.utils.sheet_to_json(worksheet, { header: 1, blankrows: false }));
            } catch (err) {
                reject(err);
            }
        };

        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

export async function getGradesInfo() {
    const ref = firestore.doc(firebaseDatabase, "OPERATION_INFO", "DATA")
    const snapshot = await firestore.getDoc(ref)

    return snapshot.data()
}

export async function setGradesInfo(info) {
    const ref = firestore.doc(firebaseDatabase, "OPERATION_INFO", "DATA")
    await firestore.updateDoc(ref, info)
    await updateOperatorsNames(info["OPERATING_GRADE"], (await getCustomersFromGrades(info["OPERATING_GRADE"], false))["full_data"])
}

export async function getRevenueInfo() {
    const ref = firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO")
    const snapshot = await firestore.getDoc(ref)

    return {
        "CLAIMED": snapshot.data()["CLAIMED_REVENUE"][globals.getOperatingGrade()],
        "UNCLAIMED": snapshot.data()["UNCLAIMED_DEBTS"][globals.getOperatingGrade()]
    }
}

/* purchases is like so:
customerUuid : {
    "ביט": amountPurchasedViaBit,
    "מזומן": amountPurchasedViaCash,
    "חוב": amountPurchasedViaDebt
}
*/
export async function importerAddBatchPurchases(purchases) {
    const customerUuids = Object.keys(purchases);
    await customerUuids.forEach(async customer => {
        await Object.keys(purchases[customer]).forEach(async paymentMethod => {
            if (purchases[customer][paymentMethod] != 0) {
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", "FAKE_ITEM"), {"CURRENT_PRICE": purchases[customer][paymentMethod]})
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEMS", "FAKE_ITEM", "PRICE_HISTORY", crypto.randomUUID()), {"PRICE": purchases[customer][paymentMethod], "TIMESTAMP": getCurrentTimestamp()})
                await savePurchase(customer, "FAKE_ITEM", 1, purchases[customer][paymentMethod])
                if (paymentMethod != "חוב") {
                    await savePayment(customer, purchases[customer][paymentMethod], paymentMethod)
                }
            }
        })
    })
}

/* payments is like so:
customerUuid : {
    "ביט": amountPayedViaBit,
    "מזומן": amountPayedViaCash,
}
*/
export async function importerAddBatchPayments(payments) {
    const customerUuids = Object.keys(payments);
    await customerUuids.forEach(async customer => {
        await Object.keys(payments[customer]).forEach(async paymentMethod => {
            if (payments[customer][paymentMethod] != 0) {
                await savePayment(customer, payments[customer][paymentMethod], paymentMethod)
            }
        })
    })
}

export async function getItemCosts(wantedUUIDs, alsoHistory = false) {
    const resultingMap = {}
    wantedUUIDs.forEach(element => {
        if (alsoHistory) {
            resultingMap[element] = {
                "CURRENT_COST": 0,
                "COST_HISTORY": []
            }
        }
        else {
            resultingMap[element] = {
                "CURRENT_COST": 0
            }
        }
    })
    const querySnapshot = await firestore.getDocs(
        firestore.collection(firebaseDatabase, "ITEM_COSTS")
    );

    await querySnapshot.forEach(async (doc) => {
        if (wantedUUIDs.includes(doc.id)) {
            resultingMap[doc.id]["CURRENT_COST"] = doc.data()["CURRENT_COST"]
            if (alsoHistory) {
                const priceHistorySnapshot = await firestore.getDocs(
                    firestore.query(firestore.collection(firebaseDatabase, "ITEM_COSTS", doc.id, "COST_HISTORY"), firestore.orderBy("TIMESTAMP"))
                );
        
                const tempArray = priceHistorySnapshot.docs.map((chDoc) => ({
                    TIMESTAMP: chDoc.data()["TIMESTAMP"],
                    COST: chDoc.data()["COST"],
                }));
    
                resultingMap[doc.id]["COST_HISTORY"] = tempArray;
            }
        }
    })

    return resultingMap;
}

export async function updateItemCosts(originalCosts, newCosts) {
    await Object.keys(newCosts).forEach(async (itemUUID) => {
        const itemRef = firestore.doc(firebaseDatabase, "ITEM_COSTS", itemUUID)
        if (originalCosts[itemUUID] != null) {
            if (newCosts[itemUUID]["CURRENT_COST"] != originalCosts[itemUUID]["CURRENT_COST"]) {
                await firestore.updateDoc(itemRef, {"CURRENT_COST": parseFloat(newCosts[itemUUID]["CURRENT_COST"])})
                await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEM_COSTS", itemUUID, "COST_HISTORY", crypto.randomUUID()), {"TIMESTAMP": getCurrentTimestamp(), "COST": parseFloat(newCosts[itemUUID]["CURRENT_COST"])})
            }
        }
        else {
            await firestore.setDoc(itemRef, {"CURRENT_COST": parseFloat(newCosts[itemUUID]["CURRENT_COST"])})
            await firestore.setDoc(firestore.doc(firebaseDatabase, "ITEM_COSTS", itemUUID, "COST_HISTORY", crypto.randomUUID()), {"TIMESTAMP": getCurrentTimestamp(), "COST": parseFloat(newCosts[itemUUID]["CURRENT_COST"])})
        }
    });
}
export async function getOperatorsNames(firebaseDatabaseIn = firebaseDatabase) {
    const snap = await firestore.getDoc(firestore.doc(firebaseDatabaseIn, "OPERATION_INFO", "DATA"))

    return snap.data()["OPERATORS_NAMES"]
}

export async function updateOperatorsNames(operating_grade, allCustomersFullData) {
    const operatorsNames = []
    allCustomersFullData.forEach((element) => {
        if (element["data"]["GRADE"] == operating_grade) {
            operatorsNames.push(element["data"]["NAME"])
        }
    })

    await firestore.updateDoc(firestore.doc(firebaseDatabase, "OPERATION_INFO", "DATA"), {"OPERATORS_NAMES" : operatorsNames})
}

// expects listener to handle a query snapshot
export function attachListenerToPurchases(listener) {
    const queryLastXSeconds = 2.5*3600
    const query = firestore.query(firestore.collection(firebaseDatabase, "PURCHASES"), firestore.orderBy("TIMESTAMP", "desc"), firestore.where("TIMESTAMP", ">=", getCurrentTimestamp() - (queryLastXSeconds)))
    firestore.onSnapshot(query, (querySnapshot) => {
        listener(querySnapshot)
    })
}

export async function deletePurchase(purchaseID) {
    const purchaseDoc = await firestore.getDoc(firestore.doc(firebaseDatabase, "PURCHASES", purchaseID))
    const paymentDoc = await firestore.getDoc(firestore.doc(firebaseDatabase, "PAYMENTS", purchaseID))
    if (purchaseDoc.exists()) {
        const purchaseData = purchaseDoc.data()
        const paymentSize = purchaseData["PRICE"] + (purchaseData["TIP_AMOUNT"] || 0)
        const UUID = purchaseData["CUSTOMER"]
        await modifyDebt(UUID, -paymentSize)
        await firestore.updateDoc(
            firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
                ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(-paymentSize)
            }
        )
        if (paymentDoc.exists()) {
            await modifyDebt(UUID, paymentSize)
            await firestore.updateDoc(
                firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
                    ["CLAIMED_REVENUE." + globals.getOperatingGrade() + "." + paymentDoc.data()["METHOD"]]: firestore.increment(-paymentSize),
                    ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(paymentSize)
                }
            )
            await firestore.deleteDoc(firestore.doc(firebaseDatabase, "PAYMENTS", purchaseID))
        }
        await firestore.deleteDoc(firestore.doc(firebaseDatabase, "PURCHASES", purchaseID))
    }
}

async function deletePurchaseBatch(purchaseID, batch) {
    const purchaseDoc = await firestore.getDoc(firestore.doc(firebaseDatabase, "PURCHASES", purchaseID))
    const paymentDoc = await firestore.getDoc(firestore.doc(firebaseDatabase, "PAYMENTS", purchaseID))
    if (purchaseDoc.exists()) {
        const purchaseData = purchaseDoc.data()
        const paymentSize = purchaseData["PRICE"] + (purchaseData["TIP_AMOUNT"] || 0)
        const UUID = purchaseData["CUSTOMER"]
        batch.update(firestore.doc(firebaseDatabase, "CUSTOMERS", UUID), {
            ["CURRENT_DEBT." + globals.getOperatingGrade()]: firestore.increment(-paymentSize)
        })
        //await modifyDebt(UUID, -paymentSize)
        batch.update(
            firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
                ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(-paymentSize)
            }
        )
        if (paymentDoc.exists()) {
            batch.update(firestore.doc(firebaseDatabase, "CUSTOMERS", UUID), {
                ["CURRENT_DEBT." + globals.getOperatingGrade()]: firestore.increment(paymentSize)
            })
            //await modifyDebt(UUID, paymentSize)
            batch.update(
                firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
                    ["CLAIMED_REVENUE." + globals.getOperatingGrade() + "." + paymentDoc.data()["METHOD"]]: firestore.increment(-paymentSize),
                    ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: firestore.increment(paymentSize)
                }
            )
            batch.delete(firestore.doc(firebaseDatabase, "PAYMENTS", purchaseID))
        }
        batch.delete(firestore.doc(firebaseDatabase, "PURCHASES", purchaseID))
    }
}

export async function deletePurchasesBatch(purchasesIDs) {
    const IDsArray = Array.from(purchasesIDs)
    const batch = firestore.writeBatch(firebaseDatabase)

    for (var i = 0; i < IDsArray.length; i++) {
        await deletePurchaseBatch(IDsArray[i], batch)
    }

    await batch.commit()
}

export async function getItemPriceAtTime(itemReference, timestamp) {
    const collection = firestore.collection(firebaseDatabase, "ITEMS", globals.referenceToUUID(itemReference), "PRICE_HISTORY")
    const snapshot = await firestore.getDocs(firestore.query(collection, firestore.orderBy("TIMESTAMP", "desc"), firestore.where("TIMESTAMP", "<=", timestamp), firestore.limit(1)))

    var price = 0
    snapshot.forEach((doc) => {
        price = doc.data()["PRICE"]
    })
    return price
}

export async function getDebtFromOperatingGrade(customerUUID, operatingGrade) {
    const collectionPurchases = firestore.collection(firebaseDatabase, "PURCHASES")
    const collectionPayments = firestore.collection(firebaseDatabase, "PAYMENTS")
    const whereStatement = firestore.and(firestore.where("CUSTOMER", "==", customerUUID), firestore.where("OPERATING_GRADE", "==", operatingGrade))
    const [snapshotPurchases, snapshotPaymentsBit, snapshotPaymentsCash] = await Promise.all([
            firestore.getAggregateFromServer(firestore.query(collectionPurchases, whereStatement), {
                totalPurchases: firestore.sum("PRICE")
            }), 
            firestore.getAggregateFromServer(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "ביט"))), {
                totalBit: firestore.sum("PAYMENT_SIZE")
            }),
            firestore.getAggregateFromServer(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "מזומן"))), {
                totalCash: firestore.sum("PAYMENT_SIZE")
            }),
        ])

    const result = {
        "purchasesDebt": snapshotPurchases.data().totalPurchases,
        "paymentsBit": snapshotPaymentsBit.data().totalBit,
        "paymentsCash": snapshotPaymentsCash.data().totalCash,
    }

    // console.log(result["purchasesDebt"])
    // console.log(result["paymentsBit"])
    // console.log(result["paymentsCash"])

    var flag = false

    if (!result["purchasesDebt"] && result["purchasesDebt"] != 0) {
        flag = true
        // console.log(result["purchasesDebt"])
        // console.log("problem purchase")
        const purchases = await firestore.getDocs(firestore.query(collectionPurchases, firestore.and(whereStatement, firestore.where("PRICE", "==", NaN))))
        for (const doc of purchases.docs) {
            const newAmount = doc.data()["AMOUNT"] || 1
            if (!doc.data()["PRICE"]) {
                // console.log(doc.data()["ITEM"].path)
                // console.log(globals.referenceToUUID(doc.data()["ITEM"].path))
                // console.log(doc.data()["TIMESTAMP"])
                // console.log(await getItemPriceAtTime(doc.data()["ITEM"].path, doc.data()["TIMESTAMP"]))
                // console.log(newAmount)
            }
            await firestore.updateDoc(firestore.doc(firebaseDatabase, "PURCHASES", doc.id), {
                "AMOUNT": newAmount,
                "PRICE": newAmount * await getItemPriceAtTime(doc.data()["ITEM"].path, doc.data()["TIMESTAMP"])
            })
        }
    }
    if (!result["paymentsBit"] && result["paymentsBit"] != 0) {
        flag = true
        // console.log(result["paymentsBit"])
        // console.log("problem bit")
        const payments = await firestore.getDocs(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "ביט"), firestore.where("PAYMENT_SIZE", "==", NaN))))
        for (const doc of payments.docs) {
            await firestore.updateDoc(firestore.doc(firebaseDatabase, "PAYMENTS", doc.id), {
                "PAYMENT_SIZE": 0
            })
        }
    }
    if (!result["paymentsCash"] && result["paymentsCash"] != 0) {
        flag = true
        // console.log(result["paymentsCash"])
        // console.log("problem cash")
        const payments = await firestore.getDocs(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "מזומן"), firestore.where("PAYMENT_SIZE", "==", NaN))))
        for (const doc of payments.docs) {
            await firestore.updateDoc(firestore.doc(firebaseDatabase, "PAYMENTS", doc.id), {
                "PAYMENT_SIZE": 0
            })
        }
    }

    if (flag) {
        return result
    }

    const [snapshotPurchasesNew, snapshotPaymentsBitNew, snapshotPaymentsCashNew] = await Promise.all([
            firestore.getAggregateFromServer(firestore.query(collectionPurchases, whereStatement), {
                totalPurchases: firestore.sum("PRICE")
            }), 
            firestore.getAggregateFromServer(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "ביט"))), {
                totalBit: firestore.sum("PAYMENT_SIZE")
            }),
            firestore.getAggregateFromServer(firestore.query(collectionPayments, firestore.and(whereStatement, firestore.where("METHOD", "==", "מזומן"))), {
                totalCash: firestore.sum("PAYMENT_SIZE")
            }),
        ])

    return {
        "purchasesDebt": snapshotPurchasesNew.data().totalPurchases,
        "paymentsBit": snapshotPaymentsBitNew.data().totalBit,
        "paymentsCash": snapshotPaymentsCashNew.data().totalCash,
    }
}

export async function updatePersonalDebt(customerUUID, debt) {
    const string = "CURRENT_DEBT." + globals.getOperatingGrade()
    await firestore.updateDoc(firestore.doc(firebaseDatabase, "CUSTOMERS", customerUUID), {[string]: debt})
}

export async function updateTotalMoney(debts, bitPayments, cashPayments) {
    await firestore.updateDoc(
        firestore.doc(firebaseDatabase, "MONEY_INFO", "INFO"), {
            ["CLAIMED_REVENUE." + globals.getOperatingGrade() + "." + "מזומן"]: cashPayments,
            ["CLAIMED_REVENUE." + globals.getOperatingGrade() + "." + "ביט"]: bitPayments,
            ["UNCLAIMED_DEBTS." + globals.getOperatingGrade()]: debts - (cashPayments + bitPayments)
        }
    )
}


export async function tempRemoveMe() {
    await firestore.updateDoc(firestore.doc(firebaseDatabase, "PURCHASES", "f5725319-2d9e-4cba-ac56-c20e351ee29f"), {"PRICE": NaN})
    await firestore.updateDoc(firestore.doc(firebaseDatabase, "PAYMENTS", "fff35658-f935-4cfa-9e73-ffbc752b594c"), {"PAYMENT_SIZE": NaN})
}