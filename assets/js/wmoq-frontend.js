/* Max Order Quantity for WooCommerce - front-end script */
(function () {
    jQuery(function($) {
        var cfg            = window.wmoqData || {};
        var maxLimit       = parseInt(cfg.maxLimit, 10) || 200;
        var phoneText      = cfg.phoneText || '';
        var phoneHref      = cfg.phoneHref || '';
        // When no phone is set in the plugin settings, try to reuse the phone link from the site header.
        if (!phoneText) {
            var $headerTel = $('header a[href^="tel:"], [data-elementor-type="header"] a[href^="tel:"], .elementor-location-header a[href^="tel:"]').first();
            if ($headerTel.length) {
                var hdrText = $.trim($headerTel.text());
                var hdrHref = String($headerTel.attr('href') || '').replace(/^tel:/i, '').trim();
                if (hdrText) phoneText = hdrText;
                if (hdrHref) phoneHref = hdrHref;
            }
        }
        var unitLabel      = cfg.unitLabel || 'boxes';
        var cartQtyMap     = cfg.cartQtyMap || {};
        var ajaxUrl        = cfg.ajaxUrl || '';
        var leadNonce      = cfg.leadNonce || '';
        var pageProductId  = parseInt(cfg.pageProductId, 10) || 0;
        var isProductPage  = !!cfg.isProductPage;
        var isCartOrCheck  = !!cfg.isCartOrCheck;
        var currencySymbol = cfg.currencySymbol || '$';
        function contactPart() {
            return phoneText
                ? 'please contact our wholesale department at <a href="tel:' + phoneHref + '">' + phoneText + '</a> or '
                : 'please ';
        }
        var hasQtyError    = false;
        var hasZeroQty     = false;
        var isUpdatingSub  = false;

        function refreshLiveCartQtyMap() {
            $.post(ajaxUrl, { action: 'wmoq_get_cart_qty_map' }, function(res) {
                if (res && res.success && res.data && typeof res.data === 'object') {
                    if (res.data.lead_nonce) {
                        leadNonce = res.data.lead_nonce;
                    }
                    cartQtyMap = res.data;
                    validateAllQtyInputs();
                }
            });
        }

        var quickViewSelectors = '#woosq-popup, .woosq-popup, .woosq-product, .woosq-content, .mfp-content, #yith-quick-view-modal, #yith-quick-view-content, .yith-quick-view, .wpc-quick-view, .quick-view-modal, .quickview-modal, .wc-quick-view-modal, [id*="quick-view"], [class*="quick-view"], [id*="quickview"], [class*="quickview"]';

        function isInsideQuickView($el) {
            return $el && $el.closest(quickViewSelectors).length > 0;
        }

        // Preserve Elementor header HTML snapshot in case a theme fragment swap empties <header>
        var cachedHeaderSnapshots = [];
        $('header.elementor-location-header, header[data-elementor-type="header"], site-header, #masthead').each(function() {
            var html = $(this).html();
            if (html && $.trim(html).length > 50) {
                cachedHeaderSnapshots.push({ el: this, html: html });
            }
        });

        function restoreHeaderIfEmptied() {
            for (var h = 0; h < cachedHeaderSnapshots.length; h++) {
                var item = cachedHeaderSnapshots[h];
                if (item.el && document.body.contains(item.el) && $.trim($(item.el).html()).length === 0) {
                    $(item.el).html(item.html);
                }
            }
        }

        // Cache original product/variation prices so >200 qty never turns Product Page or Quick View price into $0.00
        function cacheOriginalPrices() {
            $('.summary .price .woocommerce-Price-amount, .summary .price .amount, .product-page-price .amount, .entry-summary .price .amount, .product .price .amount, .woocommerce-variation-price .woocommerce-Price-amount, .woocommerce-variation-price .amount').each(function() {
                var $amt = $(this);
                var val = parseFloat($amt.text().replace(/[^0-9.]/g, ''));
                if (!isNaN(val) && val > 0 && !$amt.data('wmoq-orig-html')) {
                    $amt.data('wmoq-orig-html', $amt.html());
                    $amt.data('wmoq-orig-val', val);
                }
            });
        }

        function protectProductPriceFromZero(hasOverLimit) {
            $('.summary .price .woocommerce-Price-amount, .summary .price .amount, .product-page-price .amount, .entry-summary .price .amount, .woocommerce-variation-price .woocommerce-Price-amount, .woocommerce-variation-price .amount').each(function() {
                var $amt = $(this);
                if (!isProductPage && !isInsideQuickView($amt)) return;
                var curVal = parseFloat($amt.text().replace(/[^0-9.]/g, ''));
                var origHtml = $amt.data('wmoq-orig-html');
                if ((isNaN(curVal) || curVal === 0) && origHtml) {
                    $amt.html(origHtml);
                }
            });
        }

        // Fix #4: Ensure listing page subtotal always includes the $ currency symbol (never touching header/footer/side-cart)
        function ensureSubtotalCurrencySymbol() {
            $('[class*="subtotal"], [id*="subtotal"], .line-subtotal, .product-subtotal, .qty-subtotal, .listing-subtotal').each(function() {
                var $el = $(this);
                if (isHeaderFooterOrSideCart($el)) return;
                if ($el.find('.woocommerce-Price-currencySymbol').length > 0) return;
                var txt = $.trim($el.text());
                if (!txt) return;
                if (/^[0-9]+(?:,[0-9]{3})*(?:\.[0-9]{1,2})?$/.test(txt)) {
                    $el.text(currencySymbol + txt);
                }
            });
        }

        // Determine the exact product_id for the current form/row/quick-view (works on Simple PDP, Variable PDP, Listing, Quick View, Cart, Checkout)
        function getCurrentProductId($input) {
            var $form = $input.closest('form.variations_form, form.cart');
            var $card = $input.closest('.product, .type-product, li.product, tr, .variation-row, ' + quickViewSelectors);
            var cardIdAttr = ($card.attr('id') || '').match(/product-(\d+)/);
            var cardDomPid = cardIdAttr ? parseInt(cardIdAttr[1], 10) : 0;
            var bodyPostIdMatch = (document.body.className || '').match(/\bpostid-(\d+)\b/);
            var bodyPid = (!isInsideQuickView($input) && bodyPostIdMatch) ? parseInt(bodyPostIdMatch[1], 10) : 0;

            var pid = parseInt(
                $input.data('product_id') || $input.attr('data-product_id') ||
                $form.data('product_id') || $form.attr('data-product_id') ||
                $form.find('button[name="add-to-cart"], input[name="add-to-cart"], input[name="product_id"]').val() ||
                $card.data('product_id') || $card.attr('data-product_id') ||
                $card.find('[data-product_id]').first().attr('data-product_id') ||
                cardDomPid ||
                0,
                10
            ) || 0;
            return pid > 0 ? pid : (pageProductId > 0 ? pageProductId : bodyPid);
        }

        // Resolve how many units of THIS SPECIFIC PRODUCT + VARIATION are already in the cart
        function getExistingCartQtyForInput($input) {
            if (isCartOrCheck || !cartQtyMap) return 0;

            var byId        = cartQtyMap.by_id || {};
            var byProd      = cartQtyMap.by_prod || {};
            var byProdLabel = cartQtyMap.by_prod_label || {};

            var currentPid  = getCurrentProductId($input);
            var pidKey      = String(currentPid);
            var prodLabels  = (currentPid > 0 && byProdLabel[pidKey]) ? byProdLabel[pidKey] : {};

            var $form = $input.closest('form.variations_form, form.cart');
            var $tr   = $input.closest('tr, .variation-row, .product-variation-row');

            // 1. Standard WooCommerce variation dropdown form (<form class="variations_form">)
            if ($form.length && !$tr.length) {
                var varInputVal = $form.find('input.variation_id, input[name="variation_id"]').val();
                if (varInputVal && parseInt(varInputVal, 10) > 0) {
                    var vKey = String(parseInt(varInputVal, 10));
                    return byId[vKey] !== undefined ? (parseInt(byId[vKey], 10) || 0) : 0;
                }

                var $selects = $form.find('table.variations select');
                if ($selects.length) {
                    var matchedDropdownQty = 0;
                    $selects.each(function() {
                        var selVal  = String($(this).val() || '').trim().toLowerCase();
                        var selText = String($(this).find('option:selected').text() || '').trim().toLowerCase();
                        if (selVal && prodLabels[selVal] !== undefined) {
                            matchedDropdownQty = parseInt(prodLabels[selVal], 10) || 0;
                        } else if (selText && prodLabels[selText] !== undefined) {
                            matchedDropdownQty = parseInt(prodLabels[selText], 10) || 0;
                        }
                    });
                    return matchedDropdownQty;
                }
            }

            // 2. Multi-row variation table / listing row: match by variation_id attributes
            var candidateIds = [];
            var attrs = ['variation-id', 'variation_id', 'product-id', 'product_id', 'id'];

            for (var i = 0; i < attrs.length; i++) {
                var val = $input.attr('data-' + attrs[i]) || $input.data(attrs[i]);
                if (val && parseInt(val, 10) > 0) candidateIds.push(String(parseInt(val, 10)));
            }

            if ($tr.length) {
                for (var j = 0; j < attrs.length; j++) {
                    var rVal = $tr.data(attrs[j]) || $tr.attr('data-' + attrs[j]);
                    if (rVal && parseInt(rVal, 10) > 0) candidateIds.push(String(parseInt(rVal, 10)));
                }
                $tr.find('input[name="variation_id"], input[name*="variation"], button[data-variation_id], button[data-variation-id], a[data-variation_id], a[data-variation-id]').each(function() {
                    var c = $(this).val() || $(this).attr('data-variation_id') || $(this).attr('data-variation-id');
                    if (c && parseInt(c, 10) > 0) {
                        candidateIds.push(String(parseInt(c, 10)));
                    }
                });
            }

            var nameAttr = $input.attr('name') || '';
            var match = nameAttr.match(/\[(\d+)\]/);
            if (match && parseInt(match[1], 10) > 0) {
                candidateIds.push(String(parseInt(match[1], 10)));
            }

            for (var k = 0; k < candidateIds.length; k++) {
                var cid = candidateIds[k];
                if (cid !== pidKey && byId[cid] !== undefined) {
                    return parseInt(byId[cid], 10) || 0;
                }
            }

            // 3. Multi-row variation table: match by row text label SCOPED STRICTLY to currentPid
            if ($tr.length) {
                var cells = $tr.find('td, th, span, div').map(function() {
                    return $(this).clone().children().remove().end().text().trim().toLowerCase();
                }).get();

                for (var cIdx = 0; cIdx < cells.length; cIdx++) {
                    var cellText = cells[cIdx];
                    if (cellText && cellText.length >= 2 && prodLabels[cellText] !== undefined) {
                        return parseInt(prodLabels[cellText], 10) || 0;
                    }
                }
            }

            // 4. Simple product / listing card ONLY (NEVER fall back to parent byProd total on variation rows or variable products!)
            var isVariationInput = $input.hasClass('variation-qty-input')
                || $tr.length > 0
                || candidateIds.length > 0
                || $form.hasClass('variations_form')
                || $('input.variation-qty-input').length > 1;

            if (!isVariationInput && currentPid > 0) {
                if (byId[pidKey] !== undefined) {
                    return parseInt(byId[pidKey], 10) || 0;
                }
                if (byProd[pidKey] !== undefined) {
                    return parseInt(byProd[pidKey], 10) || 0;
                }
            }

            return 0;
        }

        function enforceNativeInputMax($input, inCartQty) {
            var remainingMax = !isCartOrCheck ? Math.max(0, maxLimit - (inCartQty || 0)) : maxLimit;
            var minVal = $input.hasClass('variation-qty-input') ? '0' : '1';
            $input.removeAttr('max').removeProp('max');
            $input.attr({
                'min': minVal,
                'data-wmoq-max': String(remainingMax),
                'step': '1',
                'inputmode': 'numeric',
                'pattern': '[0-9]*'
            });
        }

        function getNoticeContainer($input) {
            var $td = $input.closest('td, .variation-quantity');
            if ($td.length) {
                return $td;
            }
            var $flexWrap = $input.closest('.woocommerce-variation-add-to-cart');
            if ($flexWrap.length) {
                $flexWrap.css('flex-wrap', 'wrap');
                return $flexWrap;
            }
            var $form = $input.closest('form.cart');
            if ($form.length) {
                $form.css('flex-wrap', 'wrap');
                return $form;
            }
            return $input.closest('.quantity, .product, li.product, ' + quickViewSelectors);
        }

        function getTargetActionButtons() {
            var baseSelector = [
                '.single_add_to_cart_button',
                '.add_to_cart_button',
                '.ajax_add_to_cart',
                'button[name="update_cart"]',
                '.wc-proceed-to-checkout a',
                '.wc-proceed-to-checkout button',
                '.wc-proceed-to-checkout .checkout-button',
                'a.checkout-button',
                'button.checkout-button',
                'a[href*="/checkout"]',
                '#place_order',
                'button[name="woocommerce_checkout_place_order"]'
            ].join(', ');

            var $base = $(baseSelector);

            var $byText = $('button, a.button, a[class*="btn"], a[class*="checkout"], input[type="submit"], input[type="button"]').filter(function() {
                var txt = ($(this).text() || $(this).val() || '').trim().toLowerCase();
                return txt === 'add to cart'
                    || txt === 'add to order'
                    || txt === 'proceed to checkout'
                    || txt === 'checkout'
                    || txt === 'get paid'
                    || txt === 'place order'
                    || txt === 'update cart';
            });

            var $all = $base.add($byText);

            if (!isCartOrCheck) {
                $all = $all.filter(function() {
                    var $el = $(this);
                    var isInsideMiniCartOrPopup = $el.closest('.widget_shopping_cart, .woocommerce-mini-cart, .cart-drawer, .side-cart, #success-popup, .success-popup, #success-popup-overlay, .success-popup-overlay, .popup-buttons, [class*="mini-cart"], [class*="side-cart"], [id*="mini-cart"], [id*="side-cart"]').length > 0;
                    if (isInsideMiniCartOrPopup) return false;
                    // Never block navigation links to /checkout/ on Product or Listing pages
                    if ($el.is('a') && ($el.hasClass('checkout-button') || String($el.attr('href') || '').indexOf('/checkout') !== -1)) {
                        return false;
                    }
                    return true;
                });
            }

            return $all;
        }

        function setButtonsDisabledState($buttons, disabled) {
            $buttons.each(function() {
                var $btn = $(this);
                var isLink = $btn.is('a');

                if (disabled) {
                    $btn.addClass('cgm-btn-disabled')
                        .attr('aria-disabled', 'true')
                        .attr('tabindex', '-1');

                    if (isLink) {
                        if ($btn.attr('href') && !$btn.data('wmoq-orig-href')) {
                            $btn.data('wmoq-orig-href', $btn.attr('href'));
                        }
                        $btn.removeAttr('href');
                    } else {
                        $btn.prop('disabled', true);
                    }
                } else {
                    $btn.removeClass('cgm-btn-disabled')
                        .removeAttr('aria-disabled')
                        .removeAttr('tabindex');

                    if (isLink) {
                        var origHref = $btn.data('wmoq-orig-href');
                        if (origHref) {
                            $btn.attr('href', origHref);
                        }
                    } else {
                        $btn.prop('disabled', false);
                    }
                }
            });
        }

        function isHeaderFooterOrSideCart($el) {
            if (!$el || !$el.length) return false;
            return $el.closest(
                'header, footer, nav, .site-header, .site-footer, ' +
                '[data-elementor-type="header"], [data-elementor-type="footer"], ' +
                '.elementor-location-header, .elementor-location-footer, ' +
                '.ast-main-header-wrap, .ast-site-header-cart, .elementor-menu-cart__wrapper, ' +
                '.xoo-wsc-cont, .xoo-wsc-basket, .xoo-wsc-container, .widget_shopping_cart, .woocommerce-mini-cart, ' +
                '.cart-drawer, .side-cart, [class*="mini-cart"], [class*="side-cart"], [class*="xoo-wsc"]'
            ).length > 0;
        }

        // Fix #3 (D-02): Exclude invalid (> 200, combined > 200, or 0) quantities from subtotal calculation on both Product & Listing pages
        function syncSubtotalExcludingInvalid() {
            if (isCartOrCheck || isUpdatingSub) return;

            var $qtyInputs = $('input.variation-qty-input, input.qty');
            if (!$qtyInputs.length) return;

            var $subLabels = $('*:contains("Sub Total:"), *:contains("Subtotal:")')
                .not('script, style, noscript, template, textarea, html, head, body')
                .filter(function() {
                    if ($(this).children().length !== 0) return false;
                    if (isHeaderFooterOrSideCart($(this))) return false;
                    return /Sub\s*Total\s*:/i.test($(this).text());
                });

            if (!$subLabels.length) {
                ensureSubtotalCurrencySymbol();
                return;
            }

            $subLabels.each(function() {
                var $subLabel = $(this);
                var $parent   = $subLabel.parent();
                if ($parent.is('body, html') || isHeaderFooterOrSideCart($parent)) return;

                var $cardScope = $subLabel.closest('.product, li.product, form.cart, form.variations_form, .elementor-widget-container');
                var $scopedInputs = ($cardScope.length && $cardScope.find('input.variation-qty-input, input.qty').length)
                    ? $cardScope.find('input.variation-qty-input, input.qty')
                    : $qtyInputs;

                var validSubtotal = 0;
                var foundAnyPrice = false;

                $scopedInputs.each(function() {
                    var $input   = $(this);
                    var rawStr   = String($input.val() || '').trim();
                    var typedVal = parseInt(rawStr, 10) || 0;
                    var inCart   = getExistingCartQtyForInput($input);

                    // Exclude blocked quantities (> 200 alone, or typedVal + inCart > 200, or <= 0)
                    if (typedVal <= 0 || typedVal > maxLimit || (typedVal + inCart) > maxLimit) {
                        return;
                    }

                    var $row = $input.closest('tr, .variation-row, .product-variation-row, .product, li.product');
                    var unitPrice = parseFloat(
                        $input.data('price') || $input.attr('data-price') ||
                        $row.find('[data-price]').first().attr('data-price')
                    );
                    if (isNaN(unitPrice)) {
                        var $priceEl = $row.find('.price .woocommerce-Price-amount, .price .amount, td.variation-price .amount, .variation-price').first();
                        var rowText  = ($priceEl.length ? $priceEl.text() : $row.text()).replace(/,/g, '');
                        var priceMatch = rowText.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
                        if (priceMatch) {
                            unitPrice = parseFloat(priceMatch[1]);
                            foundAnyPrice = true;
                        } else {
                            unitPrice = 0;
                        }
                    } else {
                        foundAnyPrice = true;
                    }

                    validSubtotal += typedVal * unitPrice;
                });

                var formatted = currencySymbol + validSubtotal.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                });

                if (foundAnyPrice || validSubtotal === 0) {
                    isUpdatingSub = true;
                    var $target = $subLabel.next();
                    if ($target.length && !isHeaderFooterOrSideCart($target) && (/\$|NaN/i.test($target.text()) || /^[0-9,.]+$/.test($.trim($target.text())))) {
                        $target.text(formatted);
                    } else {
                        var $amountChild = $parent.find('span, strong, b').filter(function() {
                            if (isHeaderFooterOrSideCart($(this))) return false;
                            return this !== $subLabel[0] && (/\$|NaN/i.test($(this).text()) || /^[0-9,.]+$/.test($.trim($(this).text())));
                        }).first();

                        if ($amountChild.length) {
                            $amountChild.text(formatted);
                        } else if ($parent.find('input, table, form, button').length === 0) {
                            $parent.contents().filter(function() {
                                return this.nodeType === 3 && /\$?\s*(?:[\d,]+(?:\.\d{2})?|NaN)/i.test(this.nodeValue);
                            }).each(function() {
                                this.nodeValue = this.nodeValue.replace(/\$?\s*(?:[\d,]+(?:\.\d{2})?|NaN)/i, ' ' + formatted);
                            });
                        }
                    }
                    setTimeout(function() { isUpdatingSub = false; }, 0);
                }
            });

            ensureSubtotalCurrencySymbol();
        }

        function isActionButtonElement(el) {
            if (!el) return null;
            var $match = $(el).closest('button, a, input[type="submit"], input[type="button"]');
            if (!$match.length) return null;

            var $targets = getTargetActionButtons();
            if ($targets.is($match)) {
                return $match[0];
            }
            return null;
        }

        function buildOpportunityHtml(msgText, requestedQty, productId) {
            return (
                '<div class="cgm-qty-opportunity-notice" data-qty="' + requestedQty + '" data-product-id="' + productId + '">' +
                    '<div>' + msgText + contactPart() + 'give us your email and phone and we will call you right away.</div>' +
                    '<div class="cgm-ws-lead-form">' +
                        '<input type="email" inputmode="email" autocomplete="email" autocapitalize="off" autocorrect="off" spellcheck="false" class="cgm-ws-email" placeholder="Your Email Address *" aria-label="Email Address" required />' +
                        '<input type="tel" inputmode="tel" autocomplete="tel" maxlength="14" class="cgm-ws-phone" placeholder="Phone (e.g. (205)555-1234 ) *" aria-label="Phone Number" required />' +
                        '<button type="button" class="cgm-ws-lead-submit">Call Me</button>' +
                        '<div class="cgm-ws-lead-feedback" style="display:none;"></div>' +
                    '</div>' +
                '</div>'
            );
        }

        // v1.0.47: Group of qty inputs that belong to the same product (variation table / form / card)
        function getQtyGroup($input) {
            var $scope = $input.closest('table, form.variations_form, form.cart, .elementor-add-to-cart, .elementor-widget-woocommerce-product-add-to-cart, li.product, .product');
            return $scope.length ? $scope.find('input.variation-qty-input, input.qty') : $input;
        }

        function qtyGroupHasPositive($input) {
            var found = false;
            getQtyGroup($input).each(function() {
                if ((parseInt($(this).val(), 10) || 0) > 0) { found = true; return false; }
            });
            return found;
        }

        var lastFocusedQtyInput = null;
        $(document).on('focusin', 'input.variation-qty-input, input.qty', function() {
            lastFocusedQtyInput = this;
        });

        // v1.0.47: Show the Qty = 0 notice on the row(s) the user actually set to 0 — not always the first row
        function flagZeroRowsForNotice($groupInputs) {
            var $targets = $groupInputs.filter('[data-wmoq-user-zero="1"]');
            if (!$targets.length && lastFocusedQtyInput && $groupInputs.is(lastFocusedQtyInput)) {
                $targets = $(lastFocusedQtyInput);
            }
            if (!$targets.length) {
                $targets = $groupInputs.first();
            }
            $groupInputs.not($targets).removeAttr('data-wmoq-zero-flag');
            $targets.filter('.variation-qty-input').attr('data-wmoq-zero-flag', '1');

            // Render notices (sticky flags are drawn inside validateAllQtyInputs)
            validateAllQtyInputs(true);

            // Plain single-input (non-table) qty fields keep the original behaviour
            $targets.not('.variation-qty-input').each(function() {
                var $t = $(this);
                $t.addClass('cgm-input-zero');
                var $c = getNoticeContainer($t);
                if ($c.find('.cgm-qty-zero-notice').length === 0) {
                    $c.append('<div class="cgm-qty-zero-notice">Please enter a quantity of at least 1.</div>');
                }
            });
        }

        function validateAllQtyInputs(showZeroNotice) {
            hasQtyError = false;
            hasZeroQty  = false;
            var $inputs = $('input.variation-qty-input, input.qty');

            $inputs.each(function() {
                var $el = $(this);
                $el.attr({
                    'min': $el.hasClass('variation-qty-input') ? '0' : '1',
                    'step': '1',
                    'inputmode': 'numeric',
                    'pattern': '[0-9]*'
                });
            });

            $('form.woocommerce-cart-form, form.cart, form.checkout').attr('novalidate', 'novalidate');

            $inputs.each(function() {
                var $input     = $(this);
                var rawVal     = String($input.val() || '');
                var $container = getNoticeContainer($input);
                var currentPid = getCurrentProductId($input);

                if (rawVal !== '' && !/^\d+$/.test(rawVal)) {
                    var cleaned = rawVal.split(/[.,]/)[0].replace(/\D/g, '');
                    $input.val(cleaned);
                    rawVal = cleaned;
                }

                var isVariationRowInput = $input.hasClass('variation-qty-input');
                var isExplicitZero = (!isVariationRowInput && rawVal !== '' && parseInt(rawVal, 10) === 0);
                var typedVal       = parseInt(rawVal, 10) || 0;
                var inCartQty      = !isCartOrCheck ? getExistingCartQtyForInput($input) : 0;

                enforceNativeInputMax($input, inCartQty);

                var combinedQty = typedVal + inCartQty;

                // v1.0.47: Sticky Qty = 0 notice on multi-row / variation-table inputs.
                // Once a blocked Add to Cart/Order flags a row, keep its notice through any later
                // re-validation (cart fragment refresh, live cart-map AJAX, MutationObserver, etc.)
                // until the user enters a positive qty in that product's table.
                if (isVariationRowInput && $input.attr('data-wmoq-zero-flag') === '1') {
                    if (typedVal <= 0 && !qtyGroupHasPositive($input)) {
                        $input.removeClass('cgm-input-opportunity').addClass('cgm-input-zero');
                        $container.find('.cgm-qty-opportunity-notice').remove();
                        if ($container.find('.cgm-qty-zero-notice').length === 0) {
                            $container.append('<div class="cgm-qty-zero-notice">Please enter a quantity of at least 1.</div>');
                        }
                        return;
                    }
                    $input.removeAttr('data-wmoq-zero-flag');
                }

                // Fix #2: Block Qty = 0 on single-input products so it never adds 1 item to cart (keep multi-row variation tables clean at 0)
                if (isExplicitZero) {
                    hasZeroQty = true;
                    $input.removeClass('cgm-input-opportunity').addClass('cgm-input-zero');
                    $container.find('.cgm-qty-opportunity-notice').remove();
                    if (showZeroNotice) {
                        if ($container.find('.cgm-qty-zero-notice').length === 0) {
                            $container.append('<div class="cgm-qty-zero-notice">Please enter a quantity of at least 1.</div>');
                        }
                    }
                    return;
                } else {
                    $input.removeClass('cgm-input-zero');
                    $container.find('.cgm-qty-zero-notice').remove();
                }

                // Fix #1: Wholesale Opportunity Prompt (> 200) — warm teal styling, never red error
                if (typedVal > maxLimit || (typedVal > 0 && combinedQty > maxLimit)) {
                    hasQtyError = true;
                    $input.addClass('cgm-input-opportunity');

                    // D-11: Preserve exact digit string for arbitrarily large quantities (avoid IEEE-754 float/scientific notation overflow)
                    var exactDigits = rawVal.replace(/^0+/, '') || '0';
                    var exactTotalQtyStr = exactDigits;
                    if (inCartQty > 0) {
                        if (typeof BigInt !== 'undefined') {
                            try {
                                exactTotalQtyStr = (BigInt(exactDigits) + BigInt(inCartQty)).toString();
                            } catch (e) {
                                exactTotalQtyStr = String(typedVal + inCartQty);
                            }
                        } else {
                            exactTotalQtyStr = String(typedVal + inCartQty);
                        }
                    }

                    var remaining = Math.max(0, maxLimit - inCartQty);
                    var msgText = (inCartQty > 0)
                        ? 'Thank you! For better pricing on larger orders over ' + maxLimit + ' ' + unitLabel + ' (' + inCartQty + ' already in cart, ' + remaining + ' left), '
                        : 'Thank you! For better pricing on larger orders, ';

                    var $existingNotice = $container.find('.cgm-qty-opportunity-notice');
                    if ($existingNotice.length === 0) {
                        $container.append(buildOpportunityHtml(msgText, exactTotalQtyStr, currentPid));
                    } else {
                        $existingNotice.attr('data-qty', exactTotalQtyStr).attr('data-product-id', currentPid);
                        $existingNotice.children('div').first().html(
                            msgText + contactPart() + 'give us your email and phone and we will call you right away.'
                        );
                    }
                } else {
                    $input.removeClass('cgm-input-opportunity');
                    $container.find('.cgm-qty-opportunity-notice').remove();
                }
            });

            // Disable CTA per form/Elementor-widget/modal when > 200 (or Qty = 0 on single-input forms) so Quick View only disables its own button
            $('.elementor-add-to-cart, .elementor-widget-woocommerce-product-add-to-cart, form.cart, form.variations_form, form.woocommerce-cart-form, form.checkout').each(function() {
                var $f = $(this);
                if ($f.is('.elementor-add-to-cart, .elementor-widget-woocommerce-product-add-to-cart') && $f.find('form.cart, form.variations_form').length) {
                    return;
                }
                var $fInputs = $f.find('input.variation-qty-input, input.qty');
                if (!$fInputs.length) return;
                var fOver = $fInputs.filter('.cgm-input-opportunity').length > 0;
                // Sticky variation-row zero flags must never disable the CTA (clicking it re-shows the notice)
                var fZero = ($fInputs.length === 1 && $fInputs.filter('.cgm-input-zero').not('[data-wmoq-zero-flag="1"]').length > 0);
                var $fBtns = $f.find('.single_add_to_cart_button, .add_to_cart_button, .ajax_add_to_cart, button[type="submit"], button[name="update_cart"], #place_order, button:contains("ADD TO CART"), button:contains("ADD TO ORDER")');
                setButtonsDisabledState($fBtns, fOver || fZero);
            });

            if (isCartOrCheck) {
                setButtonsDisabledState(getTargetActionButtons(), hasQtyError || hasZeroQty);
            }

            if (hasQtyError) {
                hideFalseSuccessFeedback();
            } else if (!falseSuccessBlockerActive) {
                releaseFalseSuccessFeedback();
            }
            protectProductPriceFromZero(hasQtyError);
            if (!isCartOrCheck) {
                setTimeout(syncSubtotalExcludingInvalid, 0);
                setTimeout(syncSubtotalExcludingInvalid, 80);
            } else {
                ensureSubtotalCurrencySymbol();
            }
        }

        // Clear field invalid highlight & clear stale error text while typing/pasting
        $(document).on('input change', '.cgm-ws-email, .cgm-ws-phone', function() {
            var $field = $(this);
            $field.removeClass('cgm-ws-field-invalid');
            if ($field.hasClass('cgm-ws-phone')) {
                var raw = String($field.val() || '').replace(/[^0-9()\s-]/g, '');
                var digitCount = 0;
                var capped = '';
                for (var idx = 0; idx < raw.length; idx++) {
                    var ch = raw.charAt(idx);
                    if (/[0-9]/.test(ch)) {
                        if (digitCount >= 10) continue;
                        digitCount++;
                    }
                    capped += ch;
                }
                if (capped !== $field.val()) {
                    $field.val(capped);
                }
            }

            var $leadForm = $field.closest('.cgm-ws-lead-form');
            var $feedback = $leadForm.find('.cgm-ws-lead-feedback').first();
            if ($feedback.length && $feedback.is(':visible')) {
                var curEmail   = $.trim(String($leadForm.find('.cgm-ws-email').first().val() || ''));
                var curPhone   = $.trim(String($leadForm.find('.cgm-ws-phone').first().val() || ''));
                var emailNowOk = isValidWholesaleEmail(curEmail);
                var phoneNowOk = isValidWholesalePhone(curPhone);

                if (emailNowOk && phoneNowOk) {
                    $feedback.hide().text('');
                } else if ($field.hasClass('cgm-ws-email') && emailNowOk && !phoneNowOk) {
                    $feedback.css('color', '#b45309').text('Please enter a valid 10-digit phone number.');
                } else if ($field.hasClass('cgm-ws-phone') && phoneNowOk && !emailNowOk) {
                    $feedback.css('color', '#b45309').text('Please enter a valid email address (e.g., name@example.com).');
                }
            }
        });

        function isValidWholesaleEmail(email) {
            return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(String(email || '').trim());
        }

        function isValidWholesalePhone(phone) {
            var digits = String(phone || '').replace(/[^0-9]/g, '');
            return digits.length === 10;
        }

        // Submit Wholesale Lead (Requires BOTH valid Email & exact 10-digit Phone) directly from the opportunity card
        $(document).on('click', '.cgm-ws-lead-submit', function(e) {
            e.preventDefault();
            e.stopPropagation();
            var $btn        = $(this);
            var $leadForm   = $btn.closest('.cgm-ws-lead-form');
            var $notice     = $btn.closest('.cgm-qty-opportunity-notice');
            var $emailInput = $leadForm.find('.cgm-ws-email').first();
            var $phoneInput = $leadForm.find('.cgm-ws-phone').first();
            var $feedback   = $leadForm.find('.cgm-ws-lead-feedback').first();
            var email       = $.trim(String($emailInput.val() || ''));
            var phone       = $.trim(String($phoneInput.val() || ''));
            var qty         = $notice.attr('data-qty') || 0;
            var productId   = $notice.attr('data-product-id') || pageProductId || 0;

            $emailInput.removeClass('cgm-ws-field-invalid');
            $phoneInput.removeClass('cgm-ws-field-invalid');

            var emailOk = isValidWholesaleEmail(email);
            var phoneOk = isValidWholesalePhone(phone);

            if (!emailOk && !phoneOk) {
                $emailInput.addClass('cgm-ws-field-invalid');
                $phoneInput.addClass('cgm-ws-field-invalid');
                $feedback.css('color', '#b45309').text('Please enter both a valid email address and a 10-digit phone number.').show();
                $emailInput.focus();
                return;
            }
            if (!emailOk) {
                $emailInput.addClass('cgm-ws-field-invalid');
                $feedback.css('color', '#b45309').text('Please enter a valid email address (e.g., name@example.com).').show();
                $emailInput.focus();
                return;
            }
            if (!phoneOk) {
                $phoneInput.addClass('cgm-ws-field-invalid');
                $feedback.css('color', '#b45309').text('Please enter a valid 10-digit phone number.').show();
                $phoneInput.focus();
                return;
            }

            $btn.prop('disabled', true).text('Sending...');
            $.post(ajaxUrl, {
                action: 'wmoq_submit_wholesale_lead',
                nonce: leadNonce,
                email: email,
                phone: phone,
                qty: qty,
                product_id: productId,
                page_url: window.location.href
            }, function(res) {
                if (res && res.success) {
                    $notice.find('.cgm-ws-email, .cgm-ws-phone, .cgm-ws-lead-submit').addClass('cgm-ws-hidden').hide(); $btn.remove();
                    $feedback.css('color', '#0f766e').text(res.data.message).show();
                } else {
                    var msg = (res && res.data && res.data.message) ? res.data.message : 'Unable to send right now. Please try again later.' + (phoneText ? ' You can also call ' + phoneText + '.' : '');
                    $feedback.css('color', '#b45309').text(msg).show();
                    $btn.prop('disabled', false).text('Call Me');
                }
            }).fail(function() {
                $feedback.css('color', '#b45309').text('Connection error. Please try again later.' + (phoneText ? ' You can also call our wholesale department at ' + phoneText + '.' : '')).show();
                $btn.prop('disabled', false).text('Call Me');
            });
        });

        document.addEventListener('keydown', function(e) {
            var target = e.target;
            if (!target || !target.matches || !target.matches('input.variation-qty-input, input.qty')) return;

            var blockedKeys = ['.', ',', '-', '+', 'e', 'E', 'Decimal', 'Separator'];
            if (blockedKeys.indexOf(e.key) !== -1 || e.keyCode === 190 || e.keyCode === 110 || e.keyCode === 188) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }

            if (e.key === 'ArrowUp' || e.keyCode === 38) {
                var $inp    = $(target);
                var curVal  = parseInt($inp.val(), 10) || 0;
                var inCart  = !isCartOrCheck ? getExistingCartQtyForInput($inp) : 0;
                var allowed = !isCartOrCheck ? Math.max(0, maxLimit - inCart) : maxLimit;

                enforceNativeInputMax($inp, inCart);

                if (curVal >= allowed) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    return false;
                }
            }

            if (e.key === 'Enter') {
                validateAllQtyInputs(true);
                if (hasQtyError || hasZeroQty) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    return false;
                }
            }
        }, true);

        document.addEventListener('click', function(e) {
            var plusBtn = e.target.closest('.plus, .qty-plus, .quantity-plus, [class*="qty-up"], [class*="increase"]');
            if (!plusBtn) return;

            var $wrap = $(plusBtn).closest('.quantity, .variation-quantity, td, form.cart');
            var $inp  = $wrap.find('input.variation-qty-input, input.qty').first();
            if ($inp.length) {
                var curVal  = parseInt($inp.val(), 10) || 0;
                var inCart  = !isCartOrCheck ? getExistingCartQtyForInput($inp) : 0;
                var allowed = !isCartOrCheck ? Math.max(0, maxLimit - inCart) : maxLimit;

                enforceNativeInputMax($inp, inCart);

                if (curVal >= allowed) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    return false;
                }
            }
        }, true);

        document.addEventListener('beforeinput', function(e) {
            var target = e.target;
            if (!target || !target.matches || !target.matches('input.variation-qty-input, input.qty')) return;

            if (e.data && /[^0-9]/.test(e.data)) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }
        }, true);

        $(document).on('paste', 'input.variation-qty-input, input.qty', function() {
            var $input = $(this);
            setTimeout(function() {
                var val = String($input.val() || '');
                var cleaned = val.split(/[.,]/)[0].replace(/\D/g, '');
                if (val !== cleaned) {
                    $input.val(cleaned);
                }
                validateAllQtyInputs(true);
            }, 0);
        });

        var modalBlockTimer = null;
        var modalObserver   = null;

        var falseSuccessBlockerActive = false;

        // Reversible suppression: remember what we hid so a later REAL success can be restored.
        // (Plain .hide() left inline display:none on the popup forever, so the next valid
        // add-to-order showed only the dark overlay with no "Success" box.)
        function suppressEl($els) {
            $els.each(function() {
                this.setAttribute('data-wmoq-suppressed', '1');
                this.style.setProperty('display', 'none', 'important');
            });
        }

        function releaseFalseSuccessFeedback() {
            $('[data-wmoq-suppressed="1"]').each(function() {
                this.removeAttribute('data-wmoq-suppressed');
                this.style.removeProperty('display');
            });
        }

        function disarmFalseSuccessBlocker() {
            falseSuccessBlockerActive = false;
            clearTimeout(modalBlockTimer);
            if (modalObserver) {
                modalObserver.disconnect();
            }
        }

        function hideFalseSuccessFeedback() {
            suppressEl($('#success-popup, .success-popup, #success-popup-overlay, .success-popup-overlay'));
            // Strictly target ONLY standalone "Products added. What would you like to do next?" popup boxes;
            // NEVER traverse up to fixed parents/headers/Elementor sections
            $('div, section, aside').filter(function() {
                var $el = $(this);
                if ($el.closest('header, footer, nav, [data-elementor-type="header"], [data-elementor-type="footer"], .elementor-location-header, .elementor-location-footer, .elementor-sticky, .elementor-location-single, .product, main, #main, #content').length) {
                    return false;
                }
                if ($el.find('header, footer, nav, [data-elementor-type="header"], [data-elementor-type="footer"], .elementor-location-header, .product, main').length) {
                    return false;
                }
                var txt = $el.text();
                return txt.indexOf('Products added. What would you like to do next?') !== -1 && $el.children().length <= 6;
            }).each(function() { suppressEl($(this)); });

            $('.added_to_cart, .cgm-success-tick, [class*="success-tick"], [class*="added-tick"]').remove();
            $('.single_add_to_cart_button, .add_to_cart_button, button:contains("ADD TO CART"), button:contains("Add to Cart"), button:contains("ADD TO ORDER")').each(function() {
                var $b = $(this);
                $b.removeClass('added loading');
                var origBtnHtml = $b.data('wmoq-orig-btn-html');
                if (origBtnHtml && ($b.html().indexOf('✓') !== -1 || $b.html().indexOf('✔') !== -1 || $b.find('svg, i, .fa-check').length > 0)) {
                    $b.html(origBtnHtml);
                } else if ($b.text().indexOf('✓') !== -1 || $b.text().indexOf('✔') !== -1) {
                    $b.html($b.html().replace(/[✓✔]/g, ''));
                }
            });
        }

        function armFalseSuccessBlocker() {
            falseSuccessBlockerActive = true;
            hideFalseSuccessFeedback();
            if (modalObserver) {
                modalObserver.disconnect();
            }
            modalObserver = new MutationObserver(function() {
                hideFalseSuccessFeedback();
            });
            modalObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

            clearTimeout(modalBlockTimer);
            modalBlockTimer = setTimeout(function() {
                falseSuccessBlockerActive = false;
                if (modalObserver) {
                    modalObserver.disconnect();
                }
            }, 3000);
        }

        var prevCartSignature = JSON.stringify(cartQtyMap);
        var lastClickedInput  = null;

        function serializeAjaxData(data) {
            if (!data) return '';
            if (typeof data === 'string') return data;
            if (typeof FormData !== 'undefined' && data instanceof FormData) {
                var parts = [];
                data.forEach(function(v, k) { parts.push(String(k) + '=' + String(v)); });
                return parts.join('&');
            }
            if (typeof data === 'object') {
                try { return $.param(data); } catch (err) { return ''; }
            }
            return String(data);
        }

        function isAddToCartAjax(dataStr, urlStr) {
            var combined = (dataStr + '&' + urlStr).toLowerCase();
            return combined.indexOf('add_to_cart') !== -1
                || combined.indexOf('add-to-cart') !== -1
                || combined.indexOf('add_variation') !== -1
                || combined.indexOf('variations_table') !== -1
                || combined.indexOf('custom_add') !== -1;
        }

        $(document).ajaxSend(function(event, xhr, settings) {
            var dataStr = serializeAjaxData(settings && settings.data);
            var urlStr  = (settings && settings.url) ? String(settings.url) : '';
            if (dataStr.indexOf('wmoq_get_cart_qty_map') !== -1 || dataStr.indexOf('wmoq_submit_wholesale_lead') !== -1) return;

            if (isAddToCartAjax(dataStr, urlStr)) {
                disarmFalseSuccessBlocker();
                prevCartSignature = JSON.stringify(cartQtyMap);
                $('.single_add_to_cart_button, .add_to_cart_button, button:contains("ADD TO ORDER"), button:contains("ADD TO CART")').each(function() {
                    var $b = $(this);
                    if (!$b.data('wmoq-orig-btn-html') && $b.text().indexOf('✓') === -1 && $b.text().indexOf('✔') === -1) {
                        $b.data('wmoq-orig-btn-html', $b.html());
                    }
                });
            }
        });

        $(document).ajaxComplete(function(event, xhr, settings) {
            var dataStr = serializeAjaxData(settings && settings.data);
            var urlStr  = (settings && settings.url) ? String(settings.url) : '';
            if (dataStr.indexOf('wmoq_get_cart_qty_map') !== -1 || dataStr.indexOf('wmoq_submit_wholesale_lead') !== -1) return;

            var isAddAction = isAddToCartAjax(dataStr, urlStr);

            if (isAddAction) {
                $.post(ajaxUrl, { action: 'wmoq_get_cart_qty_map' }, function(res) {
                    if (res && res.success && res.data && typeof res.data === 'object') {
                        cartQtyMap = res.data;
                    }
                    var newCartSignature = JSON.stringify(cartQtyMap);
                    if (newCartSignature === prevCartSignature) {
                        armFalseSuccessBlocker();

                        var $overInput = $('input.variation-qty-input, input.qty').filter(function() {
                            var tv = parseInt($(this).val(), 10) || 0;
                            var ic = getExistingCartQtyForInput($(this));
                            return tv > maxLimit || (tv > 0 && (tv + ic) > maxLimit);
                        }).first();
                        var $targetInput = ($overInput && $overInput.length) ? $overInput : (lastClickedInput || $('input.variation-qty-input, input.qty').filter(function() {
                            return (parseInt($(this).val(), 10) || 0) > 0;
                        }).first());

                        if ($targetInput && $targetInput.length) {
                            var $container = getNoticeContainer($targetInput);
                            var currentPid = getCurrentProductId($targetInput);
                            var typedVal   = parseInt($targetInput.val(), 10) || maxLimit;
                            var inCartNow  = getExistingCartQtyForInput($targetInput);
                            var totalReq   = typedVal + inCartNow;
                            var remNow     = Math.max(0, maxLimit - inCartNow);
                            $targetInput.addClass('cgm-input-opportunity');
                            var fallbackMsg = (inCartNow > 0)
                                ? 'Thank you! For better pricing on larger orders over ' + maxLimit + ' ' + unitLabel + ' (' + inCartNow + ' already in cart, ' + remNow + ' left), '
                                : 'Thank you! For better pricing on larger orders, ';
                            if ($container.find('.cgm-qty-opportunity-notice').length === 0) {
                                $container.append(buildOpportunityHtml(fallbackMsg, totalReq, currentPid));
                            }
                            validateAllQtyInputs(false);
                        }
                    } else {
                        // Cart really changed: this is a genuine success. Undo any earlier suppression
                        // so the theme's "Success / Go to Checkout / Add More" popup is visible.
                        disarmFalseSuccessBlocker();
                        releaseFalseSuccessFeedback();
                        if (isProductPage) {
                            $('input.variation-qty-input').val('0').removeAttr('data-wmoq-preserved-qty data-wmoq-zero-flag data-wmoq-user-zero').removeClass('cgm-input-zero cgm-input-opportunity');
                            $('.cgm-qty-zero-notice, .cgm-qty-opportunity-notice').remove();
                            $('form.variations_form input.qty').val('1').removeAttr('data-wmoq-preserved-qty');
                            validateAllQtyInputs(false);
                            if ($('input.variation-qty-input').length > 0) {
                                syncSubtotalExcludingInvalid();
                            }
                        }
                        // D-08: Refresh WooCommerce / header cart fragments so guest header cart updates immediately after Add More
                        $(document.body).trigger('wc_fragment_refresh');
                    }
                });
            } else {
                // Always sync live cart map on any other cart/WooCommerce AJAX call
                refreshLiveCartQtyMap();
            }
        });

        // Also sync live cart map if theme uses native window.fetch() instead of jQuery.ajax()
        if (window.fetch && !window.__wmoqFetchHooked) {
            window.__wmoqFetchHooked = true;
            var origFetch = window.fetch;
            window.fetch = function() {
                var args = arguments;
                var reqUrl = (args[0] && typeof args[0] === 'string') ? args[0] : (args[0] && args[0].url ? args[0].url : '');
                var reqBody = (args[1] && args[1].body) ? serializeAjaxData(args[1].body) : '';
                var isFetchAdd = isAddToCartAjax(reqBody, reqUrl);
                if (isFetchAdd) {
                    prevCartSignature = JSON.stringify(cartQtyMap);
                }
                return origFetch.apply(this, args).then(function(response) {
                    if (isFetchAdd) {
                        setTimeout(refreshLiveCartQtyMap, 150);
                    }
                    return response;
                });
            };
        }

        // Wishlist Compatibility (TI WooCommerce Wishlist):
        // Keeps all Product, Listing, Quick View, Cart & Checkout logic 100% untouched while preventing
        // Wishlist "Add to Cart" / "Add Selected to Cart" / "Add All to Cart" from landing on a blank ?wc-ajax=tinvwl screen
        function isWishlistElement($el) {
            return Boolean(
                $el && $el.closest('.tinv-wishlist, .tinvwl-table-manage-list, form[action*="tinvwl"], .wishlist_table').length > 0
            );
        }

        function getWishlistRowCartQty($tr) {
            if (!$tr || !$tr.length || !cartQtyMap) return 0;
            var byId   = cartQtyMap.by_id || {};
            var byProd = cartQtyMap.by_prod || {};

            var varId  = parseInt($tr.attr('data-variation_id') || $tr.find('[data-variation_id]').attr('data-variation_id') || $tr.find('button[name="tinvwl-add-to-cart"]').attr('data-variation_id') || 0, 10) || 0;
            var prodId = parseInt($tr.attr('data-product_id') || $tr.find('[data-product_id]').attr('data-product_id') || $tr.find('button[name="tinvwl-add-to-cart"]').val() || 0, 10) || 0;

            if (!prodId) {
                var href = $tr.find('a[href*="add-to-cart="]').attr('href') || '';
                var m = href.match(/add-to-cart=(\d+)/);
                if (m) prodId = parseInt(m[1], 10) || 0;
            }

            if (varId > 0 && byId[String(varId)] !== undefined) {
                return parseInt(byId[String(varId)], 10) || 0;
            }
            if (prodId > 0) {
                if (byId[String(prodId)] !== undefined) return parseInt(byId[String(prodId)], 10) || 0;
                if (byProd[String(prodId)] !== undefined) return parseInt(byProd[String(prodId)], 10) || 0;
            }
            return 0;
        }

        function showWishlistWholesaleNotice($wishlistWrap, productId) {
            var $target = $wishlistWrap.find('.tinvwl-table-manage-list').first();
            if (!$target.length) $target = $wishlistWrap;

            var msgText = 'Thank you! For better pricing on larger orders (' + maxLimit + ' ' + unitLabel + ' already in cart), ';
            var $existing = $wishlistWrap.find('.cgm-qty-opportunity-notice');
            if ($existing.length === 0) {
                $target.before(buildOpportunityHtml(msgText, maxLimit + 1, productId));
            } else {
                $existing.attr('data-product-id', productId);
            }
        }

        $(document).on('click', '.tinv-wishlist button[name="tinvwl-add-to-cart"], .tinv-wishlist button[name="tinvwl-action-add_selected"], .tinv-wishlist button[name="tinvwl-action-add_all"], .tinv-wishlist .tinvwl-add-to-cart a', function(e) {
            var $btn = $(this);
            var $wrap = $btn.closest('.tinv-wishlist');
            if (!$wrap.length) return;

            var btnName = $btn.attr('name') || '';
            var $rowsToCheck = $();

            if (btnName === 'tinvwl-action-add_selected') {
                $rowsToCheck = $wrap.find('tbody tr').filter(function() {
                    return $(this).find('input[type="checkbox"]:checked').length > 0;
                });
            } else if (btnName === 'tinvwl-action-add_all') {
                $rowsToCheck = $wrap.find('tbody tr');
            } else {
                $rowsToCheck = $btn.closest('tr');
            }

            var blockedPid = 0;
            var allBlocked = ($rowsToCheck.length > 0);

            $rowsToCheck.each(function() {
                var $tr = $(this);
                var inCart = getWishlistRowCartQty($tr);
                if (inCart >= maxLimit) {
                    if (!blockedPid) {
                        blockedPid = parseInt($tr.find('button[name="tinvwl-add-to-cart"]').val() || $tr.attr('data-product_id') || 0, 10) || 0;
                    }
                } else {
                    allBlocked = false;
                }
            });

            if (blockedPid > 0 && allBlocked) {
                e.preventDefault();
                e.stopImmediatePropagation();
                showWishlistWholesaleNotice($wrap, blockedPid);
                return false;
            }
        });

        document.addEventListener('invalid', function(e) {
            if (e.target && e.target.matches('input.variation-qty-input, input.qty')) {
                e.preventDefault();
            }
        }, true);

        // Capture-phase click blocker on Listing, Product, Cart, Checkout:
        // 1) Prevents Qty > 200 on Listing Page from silently redirecting to Product Page without showing the wholesale message
        // 2) Prevents Qty = 0 from silently adding 1 item to cart
        document.addEventListener('click', function(e) {
            if (e.target && e.target.closest && e.target.closest('#success-popup, .success-popup, #success-popup-overlay, .success-popup-overlay, .popup-buttons')) return;
            var btn = isActionButtonElement(e.target);
            if (!btn) return;

            var $row = $(btn).closest('tr, .variation-row, .product-variation-row, .elementor-add-to-cart, .elementor-widget-woocommerce-product-add-to-cart, form.variations_form, form.cart, .product, li.product');
            var $rowInputs = $row.find('input.variation-qty-input, input.qty');

            if ($rowInputs.length) {
                var $positiveInput = $rowInputs.filter(function() {
                    return (parseInt($(this).val(), 10) || 0) > 0;
                }).first();

                if ($positiveInput.length) {
                    lastClickedInput = $positiveInput;
                } else {
                    // Every input in this row/product is 0 or empty — block so Qty 0 never adds 1 qty
                    // v1.0.47: notice goes on the row the user set to 0 and survives async re-validation
                    flagZeroRowsForNotice($rowInputs);
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    return false;
                }
            }

            validateAllQtyInputs(true);
            if (hasQtyError || btn.classList.contains('cgm-btn-disabled') || btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }
        }, true);

        // Capture-phase form submit blocker (prevents Listing Page form submission redirect when qty > 200 or qty <= 0)
        document.addEventListener('submit', function(e) {
            var form = e.target;
            if (!form || !form.querySelector) return;
            var $formInputs = $(form).find('input.variation-qty-input, input.qty');
            if (!$formInputs.length) return;

            var anyPositive = false;
            $formInputs.each(function() {
                if ((parseInt($(this).val(), 10) || 0) > 0) {
                    anyPositive = true;
                }
            });

            if (!anyPositive) {
                flagZeroRowsForNotice($formInputs);
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }

            validateAllQtyInputs(true);
            if (hasQtyError) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }
        }, true);

        document.addEventListener('keydown', function(e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;

            var btn = isActionButtonElement(e.target);
            if (!btn) return;

            validateAllQtyInputs(true);
            if (hasQtyError || hasZeroQty || btn.classList.contains('cgm-btn-disabled') || btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }
        }, true);

        $('form.checkout').on('checkout_place_order', function() {
            validateAllQtyInputs(true);
            if (hasQtyError || hasZeroQty) {
                return false;
            }
        });

        $(document).on('change', '#terms, input[name="terms"]', function() {
            setTimeout(function() { validateAllQtyInputs(false); }, 10);
        });

        document.addEventListener('focusin', function(e) {
            var btn = isActionButtonElement(e.target);
            if (btn && (btn.classList.contains('cgm-btn-disabled') || btn.getAttribute('aria-disabled') === 'true')) {
                btn.blur();
            }
        }, true);

        document.addEventListener('touchend', function(e) {
            if (e.target && e.target.closest && e.target.closest('#success-popup, .success-popup, #success-popup-overlay, .success-popup-overlay, .popup-buttons')) return;
            var btn = isActionButtonElement(e.target);
            if (!btn) return;
            validateAllQtyInputs(true);
            if (hasQtyError || btn.classList.contains('cgm-btn-disabled') || btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }
        }, { capture: true, passive: false });

        $(document.body).on('wc_fragments_refreshed wc_fragments_loaded updated_checkout updated_wc_div', function() {
            refreshLiveCartQtyMap();
            validateAllQtyInputs(false);
        });

        function stripVariationJsonMaxQty($scope) {
            var $forms = ($scope && $scope.length) ? $scope.find('form.variations_form').addBack('form.variations_form') : $('form.variations_form');
            $forms.each(function() {
                var $form = $(this);
                var variations = $form.data('product_variations');
                if (Array.isArray(variations)) {
                    var changed = false;
                    for (var i = 0; i < variations.length; i++) {
                        if (variations[i] && variations[i].max_qty !== '') {
                            variations[i].max_qty = '';
                            changed = true;
                        }
                    }
                    if (changed) {
                        $form.data('product_variations', variations);
                    }
                }
            });
        }

        // Preserve user's typed quantity across variation switches so >200 (e.g. 205) is never silently clamped back to 200
        $(document).on('mousedown focus change', 'form.variations_form select', function() {
            var $form = $(this).closest('form.variations_form');
            $form.find('input.variation-qty-input, input.qty').each(function() {
                var cur = $.trim(String($(this).val() || ''));
                if (cur !== '') {
                    $(this).attr('data-wmoq-preserved-qty', cur);
                }
            });
        });

        function restorePreservedQtyAfterVariationSwitch($form) {
            stripVariationJsonMaxQty($form);
            $form.find('input.variation-qty-input, input.qty').each(function() {
                var $inp = $(this);
                var preserved = $inp.attr('data-wmoq-preserved-qty');
                if (preserved && parseInt(preserved, 10) > maxLimit && String($inp.val()) !== preserved) {
                    $inp.val(preserved);
                }
                $inp.removeAttr('max').removeProp('max');
            });
        }

        $(document).on('found_variation show_variation reset_data woocommerce_variation_has_changed', 'form.variations_form', function(event, variation) {
            var $form = $(this);
            if (variation && typeof variation === 'object') {
                variation.max_qty = '';
            }
            restorePreservedQtyAfterVariationSwitch($form);
            setTimeout(function() {
                restorePreservedQtyAfterVariationSwitch($form);
                $('.summary .price .woocommerce-Price-amount, .summary .price .amount, .product-page-price .amount, .entry-summary .price .amount, .woocommerce-variation-price .woocommerce-Price-amount, .woocommerce-variation-price .amount').removeData('wmoq-orig-html').removeData('wmoq-orig-val');
                cacheOriginalPrices();
                validateAllQtyInputs(false);
            }, 0);
            setTimeout(function() {
                restorePreservedQtyAfterVariationSwitch($form);
                cacheOriginalPrices();
                validateAllQtyInputs(false);
            }, 60);
        });
        $(document).on('change', 'form.variations_form select, input.variation_id', function() {
            var $form = $(this).closest('form.variations_form');
            restorePreservedQtyAfterVariationSwitch($form);
            setTimeout(function() {
                restorePreservedQtyAfterVariationSwitch($form);
                validateAllQtyInputs(false);
            }, 0);
            setTimeout(function() {
                restorePreservedQtyAfterVariationSwitch($form);
                validateAllQtyInputs(false);
            }, 60);
        });

        // Fix #2 (Listing): Stop continuous audio/CTA beep & reset states on Browser Back (pageshow / bfcache)
        function resetBeepAndButtonStates() {
            document.querySelectorAll('audio, video').forEach(function(media) {
                try {
                    media.pause();
                    media.currentTime = 0;
                } catch (err) {}
            });
            $('.single_add_to_cart_button, .add_to_cart_button, .add-to-order').removeClass('beeping pulse-alert active-error loading');
        }

        window.addEventListener('pageshow', function() {
            resetBeepAndButtonStates();
            refreshLiveCartQtyMap();
        });

        // D-12: Hide floating chat widgets while user interacts with qty or wholesale form fields on mobile
        $(document).on('focusin', 'input.variation-qty-input, input.qty, .cgm-ws-email, .cgm-ws-phone, .cgm-ws-lead-submit', function() {
            document.body.classList.add('wmoq-field-focused');
        });
        $(document).on('focusout', 'input.variation-qty-input, input.qty, .cgm-ws-email, .cgm-ws-phone, .cgm-ws-lead-submit', function() {
            setTimeout(function() {
                var active = document.activeElement;
                if (!active || !$(active).is('input.variation-qty-input, input.qty, .cgm-ws-email, .cgm-ws-phone, .cgm-ws-lead-submit')) {
                    document.body.classList.remove('wmoq-field-focused');
                }
            }, 150);
        });

        // D-06: Populate fallback text for blank MIN. EXP. or UNIT PRICE cells in variation tables
        function normalizeBlankVariationCells() {
            $('table').each(function() {
                var $table = $(this);
                var $trs   = $table.find('tbody tr');
                if (!$trs.length) $trs = $table.find('tr');
                if (!$trs.find('input.variation-qty-input, input.qty').length) return;

                var expIdx   = -1;
                var priceIdx = -1;
                $table.find('thead th, tr:first-child th').each(function(idx) {
                    var hTxt = $.trim($(this).text()).toUpperCase();
                    if (hTxt.indexOf('EXP') !== -1) expIdx = idx;
                    if (hTxt.indexOf('PRICE') !== -1) priceIdx = idx;
                });

                $trs.each(function() {
                    var $tr  = $(this);
                    var $inp = $tr.find('input.variation-qty-input, input.qty').first();
                    if (!$inp.length) return;

                    var $tds = $tr.children('td');
                    var $expCell = $tr.find('td.variation-expiry, td.expiry-date, td[class*="expir"]').first();
                    if (!$expCell.length && expIdx >= 0 && $tds.eq(expIdx).length) {
                        $expCell = $tds.eq(expIdx);
                    }
                    if ($expCell.length && $.trim($expCell.text()) === '') {
                        $expCell.text('N/A');
                    }

                    var $priceCell = $tr.find('td.variation-price, td.price, td[class*="price"]').first();
                    if (!$priceCell.length && priceIdx >= 0 && $tds.eq(priceIdx).length) {
                        $priceCell = $tds.eq(priceIdx);
                    }
                    if ($priceCell.length && $.trim($priceCell.text()) === '') {
                        var fallbackPrice = parseFloat($inp.attr('data-price') || $inp.data('price'));
                        if (!isNaN(fallbackPrice) && fallbackPrice > 0) {
                            $priceCell.text(currencySymbol + fallbackPrice.toFixed(2));
                        } else {
                            $priceCell.text(currencySymbol + '0.00');
                        }
                    }
                });
            });
        }

        normalizeBlankVariationCells();
        cacheOriginalPrices();
        refreshLiveCartQtyMap();

        $(document).on('input change keyup compositionend', 'input.variation-qty-input, input.qty', function() {
            var $el = $(this);
            var raw = String($el.val() || '');
            if (raw !== '' && !/^\d+$/.test(raw)) {
                raw = raw.split(/[.,]/)[0].replace(/\D/g, '');
                $el.val(raw);
            }
            var val = $.trim(raw);
            if (val !== '') {
                $el.attr('data-wmoq-preserved-qty', val);
            }
            var isMultiRow = $el.hasClass('variation-qty-input');
            // v1.0.47: remember which variation row the user explicitly set to 0 (used to place the notice)
            if (val === '0') {
                $el.attr('data-wmoq-user-zero', '1');
            } else {
                $el.removeAttr('data-wmoq-user-zero');
                if (parseInt(val, 10) !== 0) {
                    $el.removeAttr('data-wmoq-zero-flag');
                }
            }
            validateAllQtyInputs(!isMultiRow && val === '0');
        });

        $(document).on('blur', 'input.variation-qty-input, input.qty', function() {
            var val = $.trim(String($(this).val() || ''));
            if (val.length > 1 && /^0+\d+$/.test(val)) {
                var normalized = String(parseInt(val, 10));
                $(this).val(normalized).attr('data-wmoq-preserved-qty', normalized);
                validateAllQtyInputs(normalized === '0');
            }
        });
        stripVariationJsonMaxQty($(document));
        validateAllQtyInputs(false);

        // WPC Smart Quick View (woosq) & general Quick View modal event hooks
        $(document.body).on('woosq_loaded woosq_open qv_loader_stop yith_quick_view_loaded wc_quick_view_loaded quick_view_loaded', function() {
            setTimeout(function() {
                stripVariationJsonMaxQty($(document));
                refreshLiveCartQtyMap();
                cacheOriginalPrices();
                validateAllQtyInputs(false);
            }, 30);
            setTimeout(function() {
                cacheOriginalPrices();
                validateAllQtyInputs(false);
            }, 250);
        });
        $(document).on('woosq_loaded woosq_open qv_loader_stop yith_quick_view_loaded wc_quick_view_loaded quick_view_loaded', function() {
            setTimeout(function() {
                refreshLiveCartQtyMap();
                cacheOriginalPrices();
                validateAllQtyInputs(false);
            }, 30);
        });

        // Keep $ currency symbol, Quick View inputs, and >200 price protection intact when theme/Quick View JS updates DOM
        if (window.MutationObserver) {
            var domGuardObserver = new MutationObserver(function(mutations) {
                var addedNewQtyInput = false;
                for (var m = 0; m < mutations.length; m++) {
                    var nodes = mutations[m].addedNodes;
                    for (var n = 0; n < nodes.length; n++) {
                        var node = nodes[n];
                        if (node.nodeType === 1 && (
                            (node.matches && node.matches('input.qty, input.variation-qty-input, form.cart, ' + quickViewSelectors)) ||
                            (node.querySelector && node.querySelector('input.qty, input.variation-qty-input'))
                        )) {
                            addedNewQtyInput = true;
                            break;
                        }
                    }
                    if (addedNewQtyInput) break;
                }
                if (addedNewQtyInput) {
                    normalizeBlankVariationCells();
                    stripVariationJsonMaxQty($(document));
                    cacheOriginalPrices();
                    validateAllQtyInputs(false);
                }
                restoreHeaderIfEmptied();
                ensureSubtotalCurrencySymbol();
                if (hasQtyError) {
                    protectProductPriceFromZero(true);
                }
            });
            domGuardObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
        }
    });
})();
