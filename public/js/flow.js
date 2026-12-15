//import { faker } from '/vendor/@faker-js/faker/dist/esm/locale/en_US.mjs';
import { faker } from '@faker-js/faker';

/**
 * UI Element References
 */
const UI = {
  successUrl: document.querySelector('#redirect-urls').dataset.successUrl,
  failureUrl: document.querySelector('#redirect-urls').dataset.failureUrl,
  componentTypeDropdown: document.querySelector('#component-type-dropdown'),
  localeDropdown: document.querySelector('#locale-dropdown'),
  payButtonDropdown: document.querySelector('#pay-button-dropdown'),
  multiTokenizeDropdown: document.querySelector('#multi-tokenize-dropdown'),
  captureBillingAddressDropdown: document.querySelector('#capture-billing-address-dropdown'),
  displayCvvDropdown: document.querySelector('#display-cvv-dropdown'),
  appearanceInput: document.querySelector('#appearance-input'),
  componentOptionsInput: document.querySelector('#component-options-input'),
  translationsInput: document.querySelector('#translations-input'),
  reqTextArea: document.querySelector('#req-textarea'),
  resTextArea: document.querySelector('#res-textarea'),
  refreshFlowButton: document.querySelector('#refresh-flow-button'),
  merchantOwnedPayButton: document.querySelector('#merchant-owned-pay-button'),
  flowElement: document.querySelector('#flow-element'),
  eventsTableBody: document.querySelector('#events-table-body'),
  eventsTableHead: document.querySelector('#events-table-head'),
  processingChannelId: document.querySelector('#pc-id'),
  clientId: document.querySelector('#client-id'),
  publicKey: document.querySelector('#pk'),
  secretKey: document.querySelector('#sk')
};

/**
 * Application State
 */
const state = {
  component: null,
  latestCardScheme: null,
  // Automatically calculates count based on existing rows
  get nextEventIndex() {
    return UI.eventsTableBody.rows.length + 1;
  }
};

/**
 * Helpers & Logic
 */

// Safely parse JSON from UI textareas
const safeParse = (str) => {
  try {
    return JSON.parse(str || '{}');
  } catch (e) {
    console.error("JSON Syntax Error:", e);
    return {};
  }
};

// Generate a fresh mock request body
const generateNewPayload = () => {
  const amount = faker.number.int({ min: 1000, max: 100000 });
  return {
    amount: amount,
    currency: 'USD',
    reference: `FLOW-${faker.string.alphanumeric({ length: 5, casing: 'upper' })}`,
    payment_type: 'Regular',
    display_name: 'Jeff US',
    items: [{
      name: "widget", 
      unit_price: amount, // Guaranteed to match parent amount
      quantity: 1
    }],
    billing: { address: { country: 'US' } },
    customer: {
      name: faker.person.fullName(),
      email: faker.internet.email()
    },
    customer_retry: { max_attempts: 5 },
    disabled_payment_methods: [],
    success_url: UI.successUrl,
    failure_url: UI.failureUrl,
    payment_method_configuration: {
      card: { store_payment_details: 'collect_consent' }
    },
    capture: true
  };
};

// Log events to the UI table
function logEvent(eventName, eventPayload) {
  const row = document.createElement('tr');
  const isValid = state.component ? state.component.isValid() : false;
  
  row.innerHTML = `
    <th scope='row'>${state.nextEventIndex}</th>
    <td>${eventName}</td>
    <td>${isValid}</td>
    <td><pre style="font-size: 0.75rem; margin:0; white-space: pre-wrap; word-break: break-all;">${JSON.stringify(eventPayload, null, 2)}</pre></td>
  `;
  UI.eventsTableBody.insertBefore(row, UI.eventsTableBody.firstChild);
}

/**
 * Core Flow: Render Payment Components
 */
async function renderPaymentComponents() {
  // 1. Lifecycle Cleanup
  if (state.component) {
    state.component.unmount();
    state.component = null;
  }

  state.wasValid = false;

  // 2. UI Reset
  UI.flowElement.innerHTML = '';
  UI.eventsTableBody.innerHTML = '';
  UI.eventsTableHead.innerHTML = '';
  UI.merchantOwnedPayButton.classList.add('invisible');

  try {
    // 4. Create Payment Session
    const sessionResponse = await fetch('/create-payment-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Processing-Channel-Id': UI.processingChannelId.value,
        'Client-Id': UI.clientId.value,
        'Public-Key': UI.publicKey.value,
        'Authorization': UI.secretKey.value
      },
      body: UI.reqTextArea.value
    });

    if (!sessionResponse.ok) throw new Error(`HTTP Error: ${sessionResponse.status}`);

    const paymentSession = await sessionResponse.json();
    UI.resTextArea.value = JSON.stringify(paymentSession, null, 2);

    if (!paymentSession.id) return;

    // Parse the component options from the UI text input
    const parsedComponentOptions = safeParse(UI.componentOptionsInput.value);
    
    // Ensure the card object exists, then inject the displayCvv dropdown value
    if (!parsedComponentOptions.card) {
      parsedComponentOptions.card = {};
    }
    parsedComponentOptions.card.displayCvv = UI.displayCvvDropdown.value;

    // 5. Initialize SDK
    const checkout = await CheckoutWebComponents({
      appearance: safeParse(UI.appearanceInput.value),
      componentOptions: parsedComponentOptions,
      environment: 'sandbox',
      locale: UI.localeDropdown.value,
      paymentSession: paymentSession,
      captureBillingAddress: UI.captureBillingAddressDropdown.value === 'true',
      publicKey: UI.publicKey.value,
      translations: safeParse(UI.translationsInput.value),
      
      onReady: () => {
        logEvent('onReady()', {});
        const useMerchantButton = UI.payButtonDropdown.value === 'false';
        if (useMerchantButton){ 
          UI.merchantOwnedPayButton.classList.remove('invisible');
          UI.merchantOwnedPayButton.innerHTML = 'Merchant\'s Pay Button'
        }
      },
      //onTokenized: (self, res) => logEvent('onTokenized()', res),
      onChange: async () => {
        logEvent('onChange()', {});
        if (state.component) {
          const isValid = state.component.isValid();
          if (!state.wasValid && isValid) {
            state.wasValid = true; 
            
            // Loop tokenization based on multi-tokenize dropdown value
            const tokenizeCount = parseInt(UI.multiTokenizeDropdown.value, 10) || 1;
            for (let i = 0; i < tokenizeCount; i++) {
              try {
                const startTime = performance.now(); // Start timer
                
                const tokenResult = await state.component.tokenize();
                
                const endTime = performance.now(); // End timer
                const durationMs = Math.round(endTime - startTime);
                //console.log(`tokenize() attempt ${i + 1} took ${durationMs} ms`);

                logEvent(`tokenize() ${i + 1}/${tokenizeCount} in ${durationMs} ms`, tokenResult);              
              } catch (error) {
                console.error(`Tokenization failed on attempt ${i + 1}`, error);
              }
            }
            
          } else if (!isValid) {
            // 3. Only flip it back to false if the component is actually invalid
            state.wasValid = false;
          }
        }
      },
      onPaymentCompleted: (_self, res) => {
        logEvent('onPaymentCompleted()', res)
        UI.merchantOwnedPayButton.innerHTML = 'Payment Completed';
      },
      onError: (_self, err) => {
        logEvent('onError', err)
        UI.merchantOwnedPayButton.innerHTML = 'Payment Failed';
      }
    });

    // 6. Create Component Instance
    state.component = checkout.create(UI.componentTypeDropdown.value, {
      showPayButton: UI.payButtonDropdown.value === 'true',
      // onTokenized fires on tokenization only, but not card_cvv
      // onTokenized: (self, res) => logEvent('onTokenized()', res),
      onCardBinChanged: async (self, res) => {
        logEvent('onCardBinChanged()', res)
        state.latestCardScheme = res.scheme // visa, mastercard, discover, etc
      },
      onAuthorized: (self, res) => {
        logEvent('onAuthorized()', res);
        return { continue: true };
      }/*,
      handleSubmit: async (self, res) => {

        logEvent('handleSubmit', res)

        // Submit Payment Session
        const sessionResponse = await fetch('/submit-payment-session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': UI.secretKey.value,
            'Client-Id': UI.clientId.value,
            'Session-Id': JSON.parse(UI.resTextArea.value).id
          },
          body: JSON.stringify({
            'session_data': res.session_data,
            'amount': 1000,
            'payment_type': state.latestCardScheme === 'discover' ? 'Unscheduled' : JSON.parse(UI.resTextArea.value).payment_type
          })
        });

        if (!sessionResponse.ok) throw new Error(`HTTP Error: ${sessionResponse.status}`);

        const paymentSession = await sessionResponse.json();

        console.log('response from /submit-payment-session', paymentSession)
        return paymentSession
        
      }*/
    });

    UI.eventsTableHead.innerHTML = "<tr><th>#</th><th>Event</th><th>isValid()</th><th>Payload</th></tr>";

    // 7. Mount
    const isAvailable = await state.component.isAvailable();
    logEvent('isAvailable()', isAvailable);

    if (isAvailable) {
      state.component.mount(UI.flowElement);
    }
    
  } catch (error) {
    console.error('Session Creation Failed:', error);
    UI.resTextArea.value = `Error: ${error.message}`;
  }
}

/**
 * Event Listeners
 */

// Initial Payload Setup
UI.reqTextArea.value = JSON.stringify(generateNewPayload(), null, 2);

UI.refreshFlowButton.addEventListener('click', renderPaymentComponents);

UI.merchantOwnedPayButton.addEventListener('click', async () => {
  if (!state.component) return;
  
  UI.merchantOwnedPayButton.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Submitting...';
  state.component.submit();
});