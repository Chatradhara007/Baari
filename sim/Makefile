# Built by `sam build` (BuildMethod: makefile) into the SimLayer.
# The layer holds this package unchanged plus a Linux NumPy wheel, so Lambdas run the exact
# code the tests run.
PY_VERSION ?= 3.12
ARCH ?= manylinux2014_x86_64

build-SimLayer:
	mkdir -p "$(ARTIFACTS_DIR)/python/sim"
	cp *.py "$(ARTIFACTS_DIR)/python/sim/"
	python3 -m pip install "numpy>=1.26,<3" --target "$(ARTIFACTS_DIR)/python" \
		--platform $(ARCH) --implementation cp --python-version $(PY_VERSION) --only-binary=:all: --quiet
