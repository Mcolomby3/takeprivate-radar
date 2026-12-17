# Import the yfinance library, which pulls market data from Yahoo Finance.
import yfinance as yf

# Create a Ticker for Dollarama, listed on the Toronto Stock Exchange as DOL.TO.
dollarama = yf.Ticker("DOL.TO")

# Load the quote summary dictionary that contains the company-level figures.
info = dollarama.info

# Market cap is the current share price multiplied by shares outstanding.
market_cap = info["marketCap"]

# Enterprise value is market cap plus total debt minus total cash.
enterprise_value = info["enterpriseValue"]

# EBITDA is earnings before interest, taxes, depreciation, and amortization.
ebitda = info["ebitda"]

# Free cash flow is cash from operations minus capital expenditures.
free_cash_flow = info["freeCashflow"]

# Total debt is short-term debt plus long-term interest-bearing debt.
total_debt = info["totalDebt"]

# Total cash is cash, cash equivalents, and short-term investments.
total_cash = info["totalCash"]

# Dollarama reports these figures in Canadian dollars.
currency = info["financialCurrency"]

# Print market cap, grouped with commas so the full amount is easy to read.
print(f"Market cap: {market_cap:,.0f} {currency}")

# Print enterprise value in the same currency and format.
print(f"Enterprise value: {enterprise_value:,.0f} {currency}")

# Print trailing EBITDA in the same currency and format.
print(f"EBITDA: {ebitda:,.0f} {currency}")

# Print trailing free cash flow in the same currency and format.
print(f"Free cash flow: {free_cash_flow:,.0f} {currency}")

# Print total debt in the same currency and format.
print(f"Total debt: {total_debt:,.0f} {currency}")

# Print total cash in the same currency and format.
print(f"Total cash: {total_cash:,.0f} {currency}")
