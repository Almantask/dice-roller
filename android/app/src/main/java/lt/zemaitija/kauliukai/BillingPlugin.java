package lt.zemaitija.kauliukai;

import android.app.Activity;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Native Google Play Billing wrapper for one-time in-app products (e.g. "early_supporter_pack").
 * Automatically acknowledges completed purchases so Google Play never auto-refunds after 72 hours.
 */
@CapacitorPlugin(name = "Billing")
public class BillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private interface ConnectionCallback {
        void onResult(boolean connected, String debugMessage);
    }

    private BillingClient billingClient;
    private boolean connecting = false;
    private final List<ConnectionCallback> connectionWaiters = new ArrayList<>();

    private PluginCall activePurchaseCall;
    private String activePurchaseProductId;

    @Override
    public void load() {
        billingClient = BillingClient.newBuilder(getContext())
                .setListener(this)
                .enablePendingPurchases(
                        PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()
                )
                .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (billingClient != null) {
            billingClient.endConnection();
        }
        super.handleOnDestroy();
    }

    private synchronized void withConnection(ConnectionCallback callback) {
        if (billingClient == null) {
            callback.onResult(false, "BillingClient not initialized");
            return;
        }
        if (billingClient.isReady()) {
            callback.onResult(true, "");
            return;
        }
        connectionWaiters.add(callback);
        if (connecting) {
            return;
        }
        connecting = true;
        billingClient.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult billingResult) {
                List<ConnectionCallback> waiters;
                synchronized (BillingPlugin.this) {
                    connecting = false;
                    waiters = new ArrayList<>(connectionWaiters);
                    connectionWaiters.clear();
                }
                boolean ok = billingResult.getResponseCode() == BillingResponseCode.OK;
                for (ConnectionCallback waiter : waiters) {
                    waiter.onResult(ok, billingResult.getDebugMessage());
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                List<ConnectionCallback> waiters;
                synchronized (BillingPlugin.this) {
                    connecting = false;
                    waiters = new ArrayList<>(connectionWaiters);
                    connectionWaiters.clear();
                }
                for (ConnectionCallback waiter : waiters) {
                    waiter.onResult(false, "Billing service disconnected");
                }
            }
        });
    }

    @PluginMethod
    public void getProductInfo(PluginCall call) {
        String productId = call.getString("productId", "early_supporter_pack");
        withConnection((connected, msg) -> {
            if (!connected) {
                JSObject out = new JSObject();
                out.put("available", false);
                call.resolve(out);
                return;
            }
            querySingleProduct(productId, details -> {
                JSObject out = new JSObject();
                if (details == null || details.getOneTimePurchaseOfferDetails() == null) {
                    out.put("available", false);
                    call.resolve(out);
                    return;
                }
                ProductDetails.OneTimePurchaseOfferDetails offer = details.getOneTimePurchaseOfferDetails();
                out.put("available", true);
                out.put("formattedPrice", offer.getFormattedPrice());
                out.put("title", details.getTitle());
                call.resolve(out);
            });
        });
    }

    @PluginMethod
    public void restorePurchases(PluginCall call) {
        String productId = call.getString("productId", "early_supporter_pack");
        withConnection((connected, msg) -> {
            if (!connected) {
                JSObject out = new JSObject();
                out.put("owned", false);
                call.resolve(out);
                return;
            }
            queryAndAcknowledgeOwned(productId, call, false);
        });
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String productId = call.getString("productId", "early_supporter_pack");
        Activity activity = getActivity();
        if (activity == null) {
            JSObject out = new JSObject();
            out.put("status", "unavailable");
            out.put("message", "No foreground activity");
            call.resolve(out);
            return;
        }

        withConnection((connected, msg) -> {
            if (!connected) {
                JSObject out = new JSObject();
                out.put("status", "unavailable");
                out.put("message", msg);
                call.resolve(out);
                return;
            }
            querySingleProduct(productId, details -> {
                if (details == null) {
                    JSObject out = new JSObject();
                    out.put("status", "unavailable");
                    out.put("message", "Product not active in Google Play");
                    call.resolve(out);
                    return;
                }
                synchronized (BillingPlugin.this) {
                    if (activePurchaseCall != null) {
                        JSObject busy = new JSObject();
                        busy.put("status", "cancelled");
                        call.resolve(busy);
                        return;
                    }
                    activePurchaseCall = call;
                    activePurchaseProductId = productId;
                }

                BillingFlowParams.ProductDetailsParams pdParams =
                        BillingFlowParams.ProductDetailsParams.newBuilder()
                                .setProductDetails(details)
                                .build();
                BillingFlowParams flowParams = BillingFlowParams.newBuilder()
                        .setProductDetailsParamsList(Collections.singletonList(pdParams))
                        .build();

                activity.runOnUiThread(() -> {
                    BillingResult launchRes = billingClient.launchBillingFlow(activity, flowParams);
                    int code = launchRes.getResponseCode();
                    if (code == BillingResponseCode.ITEM_ALREADY_OWNED) {
                        PluginCall pending = clearActivePurchaseCall();
                        if (pending != null) {
                            queryAndAcknowledgeOwned(productId, pending, true);
                        }
                    } else if (code != BillingResponseCode.OK) {
                        PluginCall pending = clearActivePurchaseCall();
                        if (pending != null) {
                            JSObject err = new JSObject();
                            err.put("status", code == BillingResponseCode.USER_CANCELED ? "cancelled" : "error");
                            err.put("message", launchRes.getDebugMessage());
                            pending.resolve(err);
                        }
                    }
                });
            });
        });
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult billingResult, @Nullable List<Purchase> purchases) {
        PluginCall call;
        String targetProduct;
        synchronized (this) {
            call = activePurchaseCall;
            targetProduct = activePurchaseProductId;
            activePurchaseCall = null;
            activePurchaseProductId = null;
        }

        int code = billingResult.getResponseCode();
        if (code == BillingResponseCode.OK && purchases != null) {
            Purchase matched = findMatchingPurchase(purchases, targetProduct);
            if (matched != null) {
                handlePurchaseRecord(matched, call, true);
                return;
            }
        }

        if (call == null) {
            return;
        }

        if (code == BillingResponseCode.ITEM_ALREADY_OWNED && targetProduct != null) {
            queryAndAcknowledgeOwned(targetProduct, call, true);
            return;
        }

        JSObject out = new JSObject();
        if (code == BillingResponseCode.USER_CANCELED) {
            out.put("status", "cancelled");
            out.put("cancelled", true);
        } else {
            out.put("status", "error");
            out.put("message", billingResult.getDebugMessage());
        }
        call.resolve(out);
    }

    private synchronized PluginCall clearActivePurchaseCall() {
        PluginCall call = activePurchaseCall;
        activePurchaseCall = null;
        activePurchaseProductId = null;
        return call;
    }

    private interface ProductDetailsCallback {
        void onDetails(@Nullable ProductDetails details);
    }

    private void querySingleProduct(String productId, ProductDetailsCallback callback) {
        QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(productId)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(product))
                .build();
        billingClient.queryProductDetailsAsync(params, (result, list) -> {
            if (result.getResponseCode() == BillingResponseCode.OK && list != null && !list.isEmpty()) {
                callback.onDetails(list.get(0));
            } else {
                callback.onDetails(null);
            }
        });
    }

    private void queryAndAcknowledgeOwned(String productId, PluginCall call, boolean asPurchaseStatus) {
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.INAPP)
                .build();
        billingClient.queryPurchasesAsync(params, (result, purchases) -> {
            if (result.getResponseCode() != BillingResponseCode.OK || purchases == null) {
                JSObject out = new JSObject();
                out.put("owned", false);
                if (asPurchaseStatus) out.put("status", "error");
                call.resolve(out);
                return;
            }
            Purchase matched = findMatchingPurchase(purchases, productId);
            if (matched == null) {
                JSObject out = new JSObject();
                out.put("owned", false);
                if (asPurchaseStatus) out.put("status", "error");
                call.resolve(out);
                return;
            }
            handlePurchaseRecord(matched, call, asPurchaseStatus);
        });
    }

    @Nullable
    private static Purchase findMatchingPurchase(List<Purchase> purchases, @Nullable String productId) {
        for (Purchase p : purchases) {
            if (productId == null || p.getProducts().contains(productId)) {
                return p;
            }
        }
        return null;
    }

    private void handlePurchaseRecord(Purchase purchase, @Nullable PluginCall call, boolean asPurchaseStatus) {
        int state = purchase.getPurchaseState();
        if (state == Purchase.PurchaseState.PENDING) {
            if (call != null) {
                JSObject out = new JSObject();
                out.put("owned", false);
                out.put("pending", true);
                if (asPurchaseStatus) out.put("status", "pending");
                call.resolve(out);
            }
            return;
        }
        if (state != Purchase.PurchaseState.PURCHASED) {
            if (call != null) {
                JSObject out = new JSObject();
                out.put("owned", false);
                if (asPurchaseStatus) out.put("status", "error");
                call.resolve(out);
            }
            return;
        }

        String token = purchase.getPurchaseToken();
        if (purchase.isAcknowledged()) {
            resolveOwned(call, token, asPurchaseStatus);
            return;
        }

        AcknowledgePurchaseParams ackParams = AcknowledgePurchaseParams.newBuilder()
                .setPurchaseToken(token)
                .build();
        billingClient.acknowledgePurchase(ackParams, ackResult -> {
            // Even if network flickers on acknowledgement, next startup restorePurchases retries acknowledgement
            resolveOwned(call, token, asPurchaseStatus);
        });
    }

    private static void resolveOwned(@Nullable PluginCall call, String token, boolean asPurchaseStatus) {
        if (call == null) return;
        JSObject out = new JSObject();
        out.put("owned", true);
        out.put("purchaseToken", token);
        if (asPurchaseStatus) {
            out.put("status", "purchased");
        }
        call.resolve(out);
    }
}
