# Built by `sam build` (BuildMethod: makefile) into the SimLayer.
# The layer holds this package unchanged plus a Linux NumPy wheel, so Lambdas run the exact
# code the tests run.
PY_VERSION ?= 3.12
ARCH ?= manylinux2014_x86_64
# Observed inputs for named scenarios (sim/scenarios.py). Found from this Makefile's own path, because
# sam may run make in a scratch copy of sim/. A missing file only disables its scenario (400 with a reason).
DATA_DIR ?= $(abspath $(dir $(lastword $(MAKEFILE_LIST)))../data)
DATA_FILES := srinagar-2024-12.json

build-SimLayer:
	mkdir -p "$(ARTIFACTS_DIR)/python/sim"
	cp *.py "$(ARTIFACTS_DIR)/python/sim/"
	mkdir -p "$(ARTIFACTS_DIR)/python/sim/data"
	for f in $(DATA_FILES); do \
		if [ -f "$(DATA_DIR)/$$f" ]; then cp "$(DATA_DIR)/$$f" "$(ARTIFACTS_DIR)/python/sim/data/"; \
		else echo "warning: $(DATA_DIR)/$$f missing; its named scenario will return 400"; fi; \
	done
	python3 -m pip install "numpy>=1.26,<3" --target "$(ARTIFACTS_DIR)/python" \
		--platform $(ARCH) --implementation cp --python-version $(PY_VERSION) --only-binary=:all: --quiet
