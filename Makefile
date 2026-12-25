SHELL := bash
.ONESHELL:
.SHELLFLAGS := -eu -o pipefail -c
.DELETE_ON_ERROR:
MAKEFLAGS += --warn-undefined-variables
MAKEFLAGS += --no-builtin-rules

.DEFAULT_GOAL := help

.PHONY: help ## Shows help for all PHONY targets with help text
help:
	@grep -E '^.PHONY:.*?## .*$$' $(MAKEFILE_LIST) \
	| sort \
	| sed 's/^Makefile:.PHONY: //' \
	| awk ' \
		BEGIN {FS = " *?## "}; \
		{printf "\033[36m%-30s\033[0m %s\n", $$1, $$2} \
	' \
	;

.SECONDEXPANSION:

.PHONY: test ## Run all tests
test:
	bats --recursive tests/
# Every directory under tests/ holding a test file runs, so a suite added
# anywhere needs no edit here — a suite that cannot run is
# indistinguishable from one that passes.
	@for f in $$(find tests -name 'test_*.mjs' | sort); do \
		echo "node --test $$f"; \
		node --test "$$f" || exit 1; \
	done

.PHONY: typecheck ## Type-check the JSDoc-annotated modules (tsconfig.json include list); needs `npm ci`
typecheck:
	npx tsc -p tsconfig.json

.PHONY: grilling-template ## Rebuild derived/grilling/render/template.html from its sources
grilling-template:
	node --experimental-strip-types --disable-warning=ExperimentalWarning derived/grilling/render/build.ts

.PHONY: lint ## Run all linters
lint:
	python3 scripts/check_test_rm.py tests/
	shellcheck $(shell find derived/ original/ -name '*.sh' -type f)
